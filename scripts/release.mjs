// Creates a release: raises the version in package.json, commits, tags v<version> and pushes both.
// GitHub Actions (.github/workflows/release.yml) then builds and publishes the release.
//
//   node scripts/release.mjs patch|minor|major|<x.y.z>
//
// It stops before changing anything unless the working tree is clean, the branch is main and up to
// date with origin, the tag is new, and lint and tests pass.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'

const SEMVER = /^(\d+)\.(\d+)\.(\d+)$/

// "patch", "minor", "major" or an explicit x.y.z (a leading v is allowed) that is higher than current.
export function nextVersion(current, wanted) {
  const now = SEMVER.exec(current)
  if (!now) throw new Error(`package.json has a version that is not x.y.z: ${current}`)
  const [major, minor, patch] = now.slice(1).map(Number)
  const input = String(wanted ?? '').trim().replace(/^v/, '') || 'patch'
  if (input === 'patch') return `${major}.${minor}.${patch + 1}`
  if (input === 'minor') return `${major}.${minor + 1}.0`
  if (input === 'major') return `${major + 1}.0.0`
  const next = SEMVER.exec(input)
  if (!next) throw new Error(`Give patch, minor, major or a version like 1.2.3, not "${wanted}"`)
  const parts = next.slice(1).map(Number)
  const higher = parts[0] - major || parts[1] - minor || parts[2] - patch
  if (higher <= 0) throw new Error(`${input} is not higher than the current version ${current}`)
  return parts.join('.')
}

function git(...args) {
  return execFileSync('git', args, { encoding: 'utf8' }).trim()
}

function run(command) {
  console.log(`\n> ${command}`)
  execFileSync(command, { stdio: 'inherit', shell: true })
}

function release(wanted) {
  const root = fileURLToPath(new URL('..', import.meta.url))
  process.chdir(root)
  const current = JSON.parse(readFileSync('package.json', 'utf8')).version
  const version = nextVersion(current, wanted)
  const tag = `v${version}`

  if (git('status', '--porcelain')) throw new Error('There are uncommitted changes. Commit or stash them first.')
  const branch = git('rev-parse', '--abbrev-ref', 'HEAD')
  if (branch !== 'main') throw new Error(`Releases are made from main, not ${branch}.`)
  git('fetch', '--quiet', '--tags', 'origin')
  if (git('rev-parse', 'HEAD') !== git('rev-parse', 'origin/main')) throw new Error('main is not the same as origin/main. Pull or push first.')
  if (git('tag', '--list', tag)) throw new Error(`The tag ${tag} already exists.`)

  console.log(`Releasing ${current} → ${version}`)
  run('npm run lint')
  run('npm test')
  run(`npm version ${version} --no-git-tag-version`)
  git('add', 'package.json', 'package-lock.json')
  git('commit', '--quiet', '-m', `Release ${version}`)
  git('tag', '-a', tag, '-m', `HAPanel ${version}`)
  // Atomic: either both main and the tag reach GitHub, or neither does.
  git('push', '--atomic', 'origin', 'main', tag)

  const remote = git('remote', 'get-url', 'origin').replace(/\.git$/, '').replace(/^git@github\.com:/, 'https://github.com/')
  console.log(`\nPushed ${tag}. GitHub Actions builds the release: ${remote}/actions`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    release(process.argv[2])
  } catch (error) {
    console.error(`\nRelease stopped: ${error.message}`)
    process.exit(1)
  }
}
