import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, rmdir, unlink, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { automationProxy } from '../scripts/vite-automation-proxy.js'
import { HAClient } from '../src/api/ha-client.js'
import { getSavedUrl } from '../src/api/auth.js'
import { loadConnectionConfig } from '../src/api/connection-config.js'
import { beginBrowserLogin, loadBrowserSession } from '../src/api/browser-session.js'
import { copyMondayToWorkweek, getSchedule, nextSchedulePoint, saveSchedule } from '../src/api/schedules.js'
import { validateSettings } from '../src/settings-data.js'
import { escapeHtml } from '../src/html.js'

test('browser login validates the callback and restores a session after a page reload', async (t) => {
  const origin = 'http://panel.example:8080'
  const serverUrl = 'http://ha.example:8123'
  const page = new URL(origin + '/panel/')
  let redirect
  const keys = ['localStorage', 'sessionStorage', 'location', 'history']
  const previous = Object.fromEntries(keys.map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]))
  t.after(() => {
    for (const key of keys) {
      if (previous[key]) Object.defineProperty(globalThis, key, previous[key])
      else delete globalThis[key]
    }
  })
  function storage() {
    const values = new Map()
    return {
      getItem: (key) => values.get(key) ?? null,
      setItem: (key, value) => values.set(key, value),
      removeItem: (key) => values.delete(key),
    }
  }
  globalThis.localStorage = storage()
  globalThis.sessionStorage = storage()
  globalThis.location = {
    get href() { return page.href },
    origin,
    assign(value) { redirect = new URL(value) },
  }
  globalThis.history = { replaceState: (state, unused, url) => { page.href = url } }

  let exchanges = 0
  let refreshes = 0
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(options.redirect, 'error')
    if (url === serverUrl + '/auth/revoke') {
      assert.equal(options.body.get('token'), 'refresh-test')
      return new Response(null)
    }
    assert.equal(url, serverUrl + '/auth/token')
    assert.equal(options.body.get('client_id'), origin + '/')
    if (options.body.get('grant_type') === 'authorization_code') {
      exchanges++
      assert.equal(options.body.get('code'), 'test-code')
      const verifier = options.body.get('code_verifier')
      assert.equal(createHash('sha256').update(verifier).digest('base64url'), redirect.searchParams.get('code_challenge'))
      return Response.json({ access_token: 'access-test', refresh_token: 'refresh-test', expires_in: 1800 })
    }
    refreshes++
    assert.equal(options.body.get('refresh_token'), 'refresh-test')
    return Response.json({ access_token: 'access-after-reload', expires_in: 1800 })
  })

  beginBrowserLogin(serverUrl)
  assert.equal(redirect.origin, serverUrl)
  assert.equal(redirect.searchParams.get('code_challenge_method'), 'S256')
  page.href = redirect.searchParams.get('redirect_uri')
  page.searchParams.set('code', 'test-code')
  page.searchParams.set('state', 'wrong')
  await assert.rejects(loadBrowserSession(serverUrl), /could not be completed/)
  assert.equal(exchanges, 0)

  beginBrowserLogin(serverUrl)
  page.href = redirect.searchParams.get('redirect_uri')
  page.searchParams.set('code', 'test-code')
  page.searchParams.set('state', redirect.searchParams.get('state'))
  const session = await loadBrowserSession(serverUrl)
  assert.equal(page.href, origin + '/panel/')
  assert.equal(await session.getToken(), 'access-test')
  const stored = localStorage.getItem('hapanel:browserSession')
  assert.match(stored, /refresh-test/)
  assert.doesNotMatch(stored, /access-test/)

  const restored = await loadBrowserSession(serverUrl)
  assert.deepEqual(await Promise.all([restored.getToken(), restored.getToken()]), ['access-after-reload', 'access-after-reload'])
  assert.equal(refreshes, 1)
  assert.equal(await loadBrowserSession('http://another.example'), null)
  await restored.logout()
  assert.equal(await loadBrowserSession(serverUrl), null)
})

test('local dev proxy saves schedules through a server that rejects browser origins', async (t) => {
  async function listen(handler) {
    const server = createServer(handler)
    t.after(() => server.close())
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
    return 'http://127.0.0.1:' + server.address().port
  }

  let config
  const key = 'hapanel_weekly_light_hall'
  const remote = await listen(async (request, response) => {
    if (request.headers.origin) return response.writeHead(403).end()
    assert.equal(request.headers.authorization, 'Bearer mock-token')
    assert.equal(request.url, '/api/config/automation/config/' + key)
    response.setHeader('Content-Type', 'application/json')
    if (request.method === 'POST') {
      const parts = []
      for await (const part of request) parts.push(part)
      config = JSON.parse(Buffer.concat(parts))
      return response.end(JSON.stringify({ result: 'ok' }))
    }
    if (!config) response.writeHead(404)
    response.end(JSON.stringify(config ?? { message: 'Resource not found' }))
  })

  const root = await mkdtemp(join(tmpdir(), 'hapanel-proxy-test-'))
  const configPath = join(root, 'hapanel.config.json')
  await writeFile(configPath, JSON.stringify({ serverUrl: remote }))
  t.after(async () => {
    await unlink(configPath)
    await rmdir(root)
  })
  let middleware
  automationProxy().configureServer({
    config: { root },
    middlewares: { use: (handler) => { middleware = handler } },
  })
  const panel = await listen((request, response) => middleware(request, response, () => response.writeHead(404).end()))
  const route = panel + '/__hapanel_automation/' + key
  const headers = { Origin: panel, Authorization: 'Bearer mock-token', 'X-HAPanel-Server': remote }

  assert.equal((await fetch(route, { headers: { ...headers, Origin: 'https://unrelated.example' } })).status, 403)
  assert.equal((await fetch(route, { headers: { ...headers, 'X-HAPanel-Server': 'https://unrelated.example' } })).status, 421)
  assert.equal((await fetch(route, { headers })).status, 404)
  const schedule = { trigger: [{ platform: 'time', at: '08:00:00' }] }
  const saved = await fetch(route, { method: 'POST', headers, body: JSON.stringify(schedule) })
  assert.equal(saved.status, 200)
  assert.deepEqual(await (await fetch(route, { headers })).json(), schedule)
})

test('connection config is optional and validates credentials before use', async (t) => {
  let response
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, './hapanel.config.json')
    assert.equal(options.headers.Accept, 'application/json')
    assert.equal(options.cache, 'no-store')
    return response
  })
  response = new Response(null, { status: 404 })
  assert.deepEqual(await loadConnectionConfig(), {})
  response = Response.json({ serverUrl: ' https://ha.example ', accessToken: ' test-token ' })
  assert.deepEqual(await loadConnectionConfig(), { serverUrl: 'https://ha.example', accessToken: 'test-token' })
  response = Response.json({ serverUrl: 'https://ha.example' })
  assert.equal((await loadConnectionConfig()).accessToken, undefined)
  response = Response.json({ accessToken: 123 })
  await assert.rejects(loadConnectionConfig(), /text values/)
})

test('WebSocket subscribes once, refreshes state on reconnect and rejects interrupted requests', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let socket
  const sent = []
  let snapshot
  const changes = []
  const status = []
  const eventsDuringSnapshot = new Map()
  const originalWebSocket = globalThis.WebSocket
  t.after(() => { globalThis.WebSocket = originalWebSocket })
  globalThis.WebSocket = class {
    static OPEN = 1
    static CLOSING = 2
    readyState = 1

    constructor() {
      socket = this
    }

    close() {
      this.readyState = 3
      this.onclose()
    }

    receive(message) {
      this.onmessage({ data: JSON.stringify(message) })
    }

    send(message) {
      const request = JSON.parse(message)
      sent.push(request.type)
      if (request.type === 'get_states') {
        for (const item of eventsDuringSnapshot.values()) this.receive(item)
      }
      if (request.id && request.type !== 'call_service') {
        this.receive({ type: 'result', id: request.id, success: true, result: request.type === 'get_states' ? snapshot : null })
      }
    }
  }

  const client = new HAClient('https://example.invalid', 'mock-token', {
    onStates: (entities) => { snapshot = entities },
    onStatus: (online) => { status.push(online) },
    onStateChange: (event) => { changes.push(event) },
  })
  const flush = () => new Promise(setImmediate)
  function setState(entityId, state, timestamp) {
    return {
      type: 'event',
      event: {
        event_type: 'state_changed',
        time_fired: timestamp,
        data: { entity_id: entityId, new_state: state == null ? null : { entity_id: entityId, state, last_updated: timestamp } },
      },
    }
  }

  snapshot = [{ entity_id: 'light.hall', state: 'on', last_updated: '2026-01-01T00:00:02Z' }]
  eventsDuringSnapshot.set('light.hall', setState('light.hall', 'off', '2026-01-01T00:00:01Z'))
  eventsDuringSnapshot.set('light.other', setState('light.other', 'on', '2026-01-01T00:00:03Z'))
  const initial = client.connect()
  socket.receive({ type: 'auth_ok' })
  await initial
  assert.deepEqual(sent, ['subscribe_events', 'get_states'])
  assert.deepEqual(snapshot.map(({ entity_id, state }) => [entity_id, state]), [['light.hall', 'on'], ['light.other', 'on']])
  socket.receive(setState('light.other', null, '2026-01-01T00:00:04Z'))
  assert.equal(changes[0].new_state, null)

  const interrupted = assert.rejects(client.callService('light', 'turn_off', {}, { entity_id: 'light.hall' }), /closed/)
  const oldSocket = socket
  socket.close()
  await interrupted
  assert.equal(client.pending.size, 0)
  assert.deepEqual(status, [true, false])

  eventsDuringSnapshot.clear()
  snapshot = [{ entity_id: 'light.hall', state: 'off' }]
  t.mock.timers.tick(5000)
  assert.notEqual(socket, oldSocket)
  socket.receive({ type: 'auth_ok' })
  await flush()
  assert.deepEqual(snapshot, [{ entity_id: 'light.hall', state: 'off' }])
  assert.equal(sent.filter((type) => type === 'subscribe_events').length, 2)
  const restoredSocket = socket
  client.disconnect()
  t.mock.timers.tick(10000)
  assert.equal(socket, restoredSocket)
  assert.equal(client.token, null)
  assert.deepEqual(status, [true, false, true, false])
})

test('previously saved connection migrates the URL and clears tokens', () => {
  const storage = new Map([
    ['hapanel:connection', JSON.stringify({ url: 'https://ha.example/', token: 'legacy' })],
    ['ha_token', 'legacy'],
  ])
  globalThis.localStorage = {
    getItem: (key) => storage.get(key) ?? null,
    removeItem: (key) => storage.delete(key),
    setItem: (key, value) => storage.set(key, value),
  }
  try {
    assert.equal(getSavedUrl(), 'https://ha.example/')
    assert.deepEqual([...storage], [['hapanel:connectionUrl', 'https://ha.example/']])
  } finally {
    delete globalThis.localStorage
  }
})

test('settings retain legacy room assignments and reject invalid coordinates', () => {
  assert.deepEqual(validateSettings({ rooms: [{ name: 'Hall', entityIds: ['light.hall'] }] }), {
    rooms: [{ name: 'Hall', entityIds: { 'light.hall': {} } }],
  })
  assert.throws(() => validateSettings({
    rooms: [{ name: 'Hall', entityIds: { 'light.hall': { x: '50' } } }],
  }), /coordinates/)
  assert.equal(escapeHtml(`Hall "A" & <B> 'C'`), 'Hall &quot;A&quot; &amp; &lt;B&gt; &#39;C&#39;')
})

test('workweek copying keeps existing slots and next action uses the Home Assistant time zone', () => {
  const monday = { day: 'mon', time: '08:00', value: 55 }
  const tuesday = { day: 'tue', time: '08:00', value: 20 }
  const points = [monday, tuesday]
  assert.deepEqual(copyMondayToWorkweek(points), ['wed', 'thu', 'fri'].map((day) => ({ ...monday, day })))
  assert.equal(nextSchedulePoint(points, new Date('2026-12-14T06:59:00Z'), 'Europe/Oslo'), monday)
  assert.equal(nextSchedulePoint(points, new Date('2026-12-14T07:00:00Z'), 'Europe/Oslo'), tuesday)
  assert.equal(nextSchedulePoint(points, new Date('2026-12-19T11:00:00Z'), 'Europe/Oslo'), monday)
})

test('wall panel settings preserve defaults and validate time and inactivity', () => {
  assert.deepEqual(validateSettings({ wallPanel: { nightDimming: true, homeAfter: 5 } }).wallPanel,
    { nightDimming: true, nightStart: '22:00', nightEnd: '07:00', homeAfter: 5 })
  assert.throws(() => validateSettings({ wallPanel: { nightStart: '24:00' } }), /wall panel/)
  assert.throws(() => validateSettings({ wallPanel: { homeAfter: -1 } }), /wall panel/)
})

test('weekly plans round-trip through Home Assistant format and detect changes', async () => {
  const automations = new Map()
  async function request(path, method, data) {
    if (method === 'GET') return automations.get(path) ?? null
    if (method === 'POST') automations.set(path, structuredClone(data))
    if (method === 'DELETE') automations.delete(path)
  }

  const light = 'light.hall'
  const initial = await getSchedule(request, light)
  const points = [{ day: 'mon', time: '08:00', value: 55 }, { day: 'tue', time: '08:00', value: 0 }]
  const saved = await saveSchedule(request, light, points, initial.revision, true)
  assert.deepEqual(saved.points, points)
  const config = automations.values().next().value
  assert.equal(config.trigger.length, 1)
  assert.deepEqual(config.action[0].choose.map(({ sequence }) => sequence[0]), [
    { service: 'light.turn_on', target: { entity_id: light }, data: { brightness_pct: 55 } },
    { service: 'light.turn_off', target: { entity_id: light } },
  ])
  await assert.rejects(saveSchedule(request, light, [points[0], points[0]], saved.revision, true), /once/)
  config.alias = 'Edited in Home Assistant'
  await assert.rejects(saveSchedule(request, light, [], saved.revision, true), /changed/)
  const updated = await getSchedule(request, light)
  assert.deepEqual((await saveSchedule(request, light, [], updated.revision, true)).points, [])

  const thermostat = 'climate.hall'
  const thermostatSchedule = await getSchedule(request, thermostat)
  const thermostatPoints = [{ day: 'sat', time: '23:59', value: 19.5 }]
  const result = await saveSchedule(request, thermostat, thermostatPoints, thermostatSchedule.revision)
  assert.deepEqual(result.points, thermostatPoints)
  assert.equal(automations.values().next().value.action[0].choose[0].sequence[0].data.temperature, 19.5)
})
