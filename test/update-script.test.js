// Runs scripts/ha/hapanel_update.py against a local stand-in for the GitHub API.
import assert from 'node:assert/strict'
import { execFile, spawnSync } from 'node:child_process'
import { createServer } from 'node:http'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { fileURLToPath } from 'node:url'

const script = fileURLToPath(new URL('../scripts/ha/hapanel_update.py', import.meta.url))
const python = ['python3', 'python', 'py'].find((cmd) => {
  const result = spawnSync(cmd, ['--version'], { encoding: 'utf8' })
  return result.status === 0 && /Python 3\.(1[2-9]|[2-9]\d)/.test(result.stdout + result.stderr)
})
const skip = python ? false : 'needs Python 3.12 or newer'

const TOKEN = 'ghp_test_secret_token'
const NEW_BUILD = '1800000000002'
const OLD_BUILD = '1800000000001'
const OLDER_BUILD = '1800000000000'

let api, storage, apiUrl, storageUrl, work
const requests = []
let release, archive

function listen(server) {
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)))
}

function makeArchive(files) {
  const folder = mkdtempSync(join(work, 'dist-'))
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(join(folder, name, '..'), { recursive: true })
    writeFileSync(join(folder, name), content)
  }
  const file = join(work, `archive-${requests.length}-${Math.random().toString(36).slice(2)}.tar.gz`)
  // Same layout as `tar -czf hapanel-dist.tar.gz -C dist .` in the release workflow.
  const pack = "import sys, tarfile\nwith tarfile.open(sys.argv[1], 'w:gz') as tar: tar.add(sys.argv[2], arcname='.')"
  const result = spawnSync(python, ['-c', pack, file, folder], { encoding: 'utf8' })
  assert.equal(result.status, 0, result.stderr)
  return readFileSync(file)
}

function releaseFiles(version = '1.0.2', build = NEW_BUILD) {
  return {
    'index.html': `<script src="./assets/index-${build}-abc.js"></script>`,
    'version.json': JSON.stringify({ version, build }),
    [`assets/index-${build}-abc.js`]: 'new code',
    'sw.js': 'new worker',
  }
}

before(async () => {
  if (skip) return
  work = mkdtempSync(join(tmpdir(), 'hapanel-update-'))
  storage = createServer((req, res) => {
    requests.push({ host: 'storage', url: req.url, auth: req.headers.authorization })
    res.writeHead(200, { 'Content-Type': 'application/octet-stream' })
    res.end(archive)
  })
  api = createServer((req, res) => {
    requests.push({ host: 'api', url: req.url, auth: req.headers.authorization, accept: req.headers.accept })
    if (req.headers.authorization !== `Bearer ${TOKEN}`) {
      res.writeHead(401).end('{"message":"Bad credentials"}')
    } else if (req.url === '/repos/TrueCapslock/hapanel/releases/latest') {
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(release))
    } else if (req.url === '/assets/7') {
      // Like GitHub: the asset is served from another host after a redirect.
      res.writeHead(302, { Location: `${storageUrl}/download/7` }).end()
    } else {
      res.writeHead(404).end()
    }
  })
  apiUrl = `http://127.0.0.1:${await listen(api)}`
  // Another port is another host to the script, just like GitHub's storage host.
  storageUrl = `http://127.0.0.1:${await listen(storage)}`
})

after(() => {
  api?.close()
  storage?.close()
  if (work) rmSync(work, { recursive: true, force: true })
})

function htdocs(files = {}) {
  const folder = mkdtempSync(join(work, 'htdocs-'))
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(join(folder, name, '..'), { recursive: true })
    writeFileSync(join(folder, name), content)
  }
  return folder
}

function secrets(content) {
  const file = join(work, `secrets-${Math.random().toString(36).slice(2)}.yaml`)
  writeFileSync(file, content)
  return file
}

function run(action, { folder, secretsFile = secrets(`other: x\nhapanel_github_token: "${TOKEN}"  # read only\n`) }) {
  return new Promise((resolve, reject) => {
    execFile(python, [script, action], {
      env: { ...process.env, HAPANEL_GITHUB_TOKEN: '', HAPANEL_API: apiUrl, HAPANEL_HTDOCS: folder, HAPANEL_SECRETS: secretsFile },
      timeout: 30000,
    }, (error, stdout, stderr) => {
      if (error) return reject(Object.assign(error, { stderr }))
      assert.ok(!stdout.includes(TOKEN) && !stderr.includes(TOKEN), 'the token is never printed')
      resolve(JSON.parse(stdout))
    })
  })
}

function publish(version, files) {
  archive = makeArchive(files)
  release = { tag_name: `v${version}`, assets: [{ name: 'hapanel-dist.tar.gz', url: `${apiUrl}/assets/7` }] }
}

test('check compares the installed version with the latest release, using the token from secrets.yaml', { skip }, async () => {
  publish('1.0.2', releaseFiles())
  const folder = htdocs({ 'version.json': JSON.stringify({ version: '1.0.1', build: OLD_BUILD }) })
  requests.length = 0
  assert.deepEqual(await run('check', { folder }), { ok: true, installed: '1.0.1', build: OLD_BUILD, latest: '1.0.2', available: true })
  assert.deepEqual(requests.map(({ url, auth }) => [url, auth]), [['/repos/TrueCapslock/hapanel/releases/latest', `Bearer ${TOKEN}`]])

  writeFileSync(join(folder, 'version.json'), JSON.stringify({ version: '1.0.2', build: NEW_BUILD }))
  assert.equal((await run('check', { folder })).available, false)
  assert.equal((await run('check', { folder: htdocs() })).installed, '', 'a folder without version.json counts as not installed')
})

test('update installs the release, keeps the previous build and removes older ones', { skip }, async () => {
  publish('1.0.2', releaseFiles())
  const folder = htdocs({
    'index.html': 'old index',
    'version.json': JSON.stringify({ version: '1.0.1', build: OLD_BUILD }),
    [`assets/index-${OLD_BUILD}-old.js`]: 'old code',
    [`assets/index-${OLDER_BUILD}-older.js`]: 'older code',
    'assets/apartment-blueprint.png': 'picture without build number',
    'hapanel-config.json': 'not part of the release',
  })
  requests.length = 0

  assert.deepEqual(await run('update', { folder }), { ok: true, installed: '1.0.2', build: NEW_BUILD, latest: '1.0.2', available: false })
  assert.equal(readFileSync(join(folder, 'index.html'), 'utf8'), releaseFiles()['index.html'])
  assert.deepEqual(JSON.parse(readFileSync(join(folder, 'version.json'), 'utf8')), { version: '1.0.2', build: NEW_BUILD })
  assert.equal(readFileSync(join(folder, 'sw.js'), 'utf8'), 'new worker')
  assert.deepEqual(readdirSync(join(folder, 'assets')).sort(), [
    'apartment-blueprint.png', `index-${OLD_BUILD}-old.js`, `index-${NEW_BUILD}-abc.js`,
  ].sort())
  assert.ok(existsSync(join(folder, 'hapanel-config.json')), 'files outside the release are left alone')
  assert.deepEqual(readdirSync(folder).filter((name) => name.startsWith('.')), [], 'no temporary files are left')

  assert.equal(requests.find(({ url }) => url === '/assets/7').accept, 'application/octet-stream')
  assert.equal(requests.find(({ host }) => host === 'storage').auth, undefined, 'the token is not sent to the storage host')
})

test('a broken release file is refused and the installed panel is left untouched', { skip }, async () => {
  const files = releaseFiles()
  delete files['index.html']
  publish('1.0.2', files)
  const before = { 'index.html': 'old index', 'version.json': JSON.stringify({ version: '1.0.1', build: OLD_BUILD }) }
  const folder = htdocs(before)

  const answer = await run('update', { folder })
  assert.deepEqual(answer, { ok: false, error: 'The release file has no index.html' })
  assert.equal(readFileSync(join(folder, 'index.html'), 'utf8'), 'old index')
  assert.deepEqual(readdirSync(folder).sort(), ['index.html', 'version.json'])

  publish('1.0.2', releaseFiles('1.0.3'))
  assert.deepEqual(await run('update', { folder }), { ok: false, error: 'The release file holds version 1.0.3, expected 1.0.2' })
  assert.equal(readFileSync(join(folder, 'index.html'), 'utf8'), 'old index')
})

test('missing or rejected tokens and missing releases give a readable error', { skip }, async () => {
  publish('1.0.2', releaseFiles())
  const folder = htdocs()
  assert.deepEqual(await run('check', { folder, secretsFile: secrets('other: x\n') }),
    { ok: false, error: 'hapanel_github_token is missing from secrets.yaml' })
  assert.deepEqual(await run('check', { folder, secretsFile: secrets('hapanel_github_token: wrong\n') }),
    { ok: false, error: 'GitHub rejected the token (401)' })

  release = { tag_name: 'v1.0.2', assets: [] }
  assert.deepEqual(await run('check', { folder }), { ok: false, error: 'The latest release has no hapanel-dist.tar.gz' })
  assert.deepEqual(await run('nonsense', { folder }), { ok: false, error: 'Usage: hapanel_update.py check|update' })
  assert.deepEqual(await run('update', { folder: join(folder, 'missing') }), { ok: false, error: `${join(folder, 'missing')} does not exist` })
})
