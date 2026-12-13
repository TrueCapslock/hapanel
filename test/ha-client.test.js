import assert from 'node:assert/strict'
import { test } from 'node:test'
import { HAClient } from '../src/api/ha-client.js'
import { installFakeWebSocket } from './support/fake-websocket.js'

const flush = () => new Promise((resolve) => setImmediate(resolve))

function setup(t, handlers = {}, callbacks = {}) {
  const ws = installFakeWebSocket(handlers)
  t.after(() => ws.restore())
  const events = { states: [], status: [], changes: [] }
  const client = new HAClient('https://ha.example:8123/', callbacks.token ?? 'token-1', {
    onStates: (states) => events.states.push(states),
    onStatus: (online) => events.status.push(online),
    onStateChange: (change) => events.changes.push(change),
  })
  t.after(() => client.disconnect())
  return { ws, client, events }
}

test('the client only accepts plain http(s) server addresses', () => {
  assert.equal(new HAClient(' http://homeassistant.local:8123// ', 'x').baseUrl, 'http://homeassistant.local:8123')
  for (const url of ['ftp://ha.example', 'https://user:pw@ha.example', 'https://ha.example/?a=1', 'https://ha.example/#x', 'not a url']) {
    assert.throws(() => new HAClient(url, 'x'), undefined, url)
  }
})

test('connecting authenticates with the token, subscribes and reports states', async (t) => {
  const { ws, client, events } = setup(t, { get_states: [{ entity_id: 'light.hall', state: 'on' }] }, {
    token: async () => 'fresh-token',
  })
  await client.connect()
  assert.equal(ws.last.url, 'wss://ha.example:8123/api/websocket')
  assert.equal(ws.last.sent[0].access_token, 'fresh-token')
  assert.deepEqual(ws.last.types, ['auth', 'subscribe_events', 'get_states'])
  assert.equal(client.connected, true)
  assert.deepEqual(events.status, [true])
  assert.deepEqual(events.states, [[{ entity_id: 'light.hall', state: 'on' }]])

  ws.last.receive('not json')
  ws.last.receive({
    type: 'event',
    event: { event_type: 'state_changed', time_fired: 't1', data: { entity_id: 'light.hall', new_state: { state: 'off' } } },
  })
  ws.last.receive({ type: 'event', event: { event_type: 'call_service', data: {} } })
  assert.deepEqual(events.changes, [{ entity_id: 'light.hall', new_state: { state: 'off' }, time_fired: 't1' }])
})

test('an invalid token or a silent server fails the connection', async (t) => {
  const rejected = setup(t, { auth: 'auth_invalid' })
  await assert.rejects(rejected.client.connect(), /Invalid Home Assistant token/)
  assert.equal(rejected.client.connected, false)
  assert.equal(rejected.ws.last.readyState, 3, 'socket is closed')
  assert.deepEqual(rejected.events.status, [])

  t.mock.timers.enable({ apis: ['setTimeout'] })
  const silent = setup(t, { auth: 'silent' })
  const connecting = silent.client.connect()
  await flush()
  t.mock.timers.tick(10000)
  await assert.rejects(connecting, /authentication timed out/)
})

test('connecting after disconnect is refused', async (t) => {
  const { client, ws } = setup(t)
  client.disconnect()
  await assert.rejects(client.connect(), /Disconnected from Home Assistant/)
  assert.equal(ws.sockets.length, 0)
})

test('requests report Home Assistant errors, time-outs and a closed connection', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] })
  const { client } = setup(t, {
    'config/area_registry/list': () => { throw new Error('Unauthorized') },
    'config/entity_registry/list': () => { throw {} },
    get_config: 'silent',
  })
  assert.throws(() => client.callService('light', 'turn_on', {}, {}), /disconnected/)
  await assert.rejects(client.send({ type: 'get_config' }), /disconnected/)

  const connecting = client.connect()
  await flush()
  await connecting
  await assert.rejects(client.getAreaRegistry(), /Unauthorized/)
  await assert.rejects(client.getEntityRegistry(), /Home Assistant request failed/)

  const config = client.getConfig()
  await flush()
  t.mock.timers.tick(10000)
  await assert.rejects(config, /request timed out/)
  assert.equal(client.pending.size, 0)
})

test('a failed heartbeat reconnects after five seconds and disconnect stops retrying', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] })
  const { ws, client, events } = setup(t)
  const connecting = client.connect()
  await flush()
  await connecting
  assert.equal(ws.sockets.length, 1)

  ws.handlers.ping = 'silent'
  t.mock.timers.tick(30000)
  await flush()
  assert.equal(ws.sockets[0].types.at(-1), 'ping')
  t.mock.timers.tick(10000)
  await flush()
  assert.equal(client.connected, false)
  assert.deepEqual(events.status, [true, false])
  assert.equal(ws.sockets[0].readyState, 3)

  delete ws.handlers.ping
  t.mock.timers.tick(4999)
  await flush()
  assert.equal(ws.sockets.length, 1, 'waits five seconds before reconnecting')
  t.mock.timers.tick(1)
  for (let i = 0; i < 4; i++) await flush()
  assert.equal(ws.sockets.length, 2)
  assert.equal(client.connected, true)
  assert.deepEqual(events.status, [true, false, true])

  ws.last.close()
  client.disconnect()
  t.mock.timers.tick(60000)
  await flush()
  assert.equal(ws.sockets.length, 2, 'no reconnect after disconnect')
  assert.equal(client.token, null)
})

test('a failed reconnect is retried', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] })
  const { ws, client } = setup(t)
  const connecting = client.connect()
  await flush()
  await connecting

  ws.handlers.auth = 'auth_invalid'
  ws.last.close()
  t.mock.timers.tick(5000)
  for (let i = 0; i < 4; i++) await flush()
  assert.equal(ws.sockets.length, 2)
  assert.equal(client.connected, false)

  ws.handlers.auth = 'auth_ok'
  t.mock.timers.tick(5000)
  for (let i = 0; i < 4; i++) await flush()
  assert.equal(ws.sockets.length, 3)
  assert.equal(client.connected, true)
})

function mockFetch(t, respond) {
  const calls = []
  const original = globalThis.fetch
  t.after(() => { globalThis.fetch = original })
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options })
    return respond(url, options)
  }
  return calls
}

const json = (body, status = 200) => new Response(body == null ? 'not json' : JSON.stringify(body), { status })

test('automation requests send the token and map Home Assistant responses', async (t) => {
  const { client } = setup(t, {}, { token: async () => 'admin-token' })
  await assert.rejects(client.automationRequest('/api/config/automation/config/x', 'GET'), /disconnected/)
  await client.connect()

  let reply = json({ id: 'x' })
  const calls = mockFetch(t, () => reply)
  assert.deepEqual(await client.automationRequest('/api/config/automation/config/x', 'POST', { alias: 'A' }), { id: 'x' })
  assert.equal(calls[0].url, 'https://ha.example:8123/api/config/automation/config/x')
  assert.equal(calls[0].options.method, 'POST')
  assert.equal(calls[0].options.headers.Authorization, 'Bearer admin-token')
  assert.equal(calls[0].options.headers['Content-Type'], 'application/json')
  assert.equal(calls[0].options.body, '{"alias":"A"}')
  assert.equal(calls[0].options.redirect, 'error')

  reply = json({ message: 'Resource not found' }, 404)
  assert.equal(await client.automationRequest('/x', 'GET'), null)
  assert.equal(calls.at(-1).options.headers['Content-Type'], undefined)
  reply = json({ message: 'Resource not found' }, 404)
  await assert.rejects(client.automationRequest('/x', 'DELETE'), /Resource not found/)
  reply = json({ message: 'Unauthorized' }, 401)
  await assert.rejects(client.automationRequest('/x', 'GET'), /administrator token/)
  reply = json(null, 403)
  await assert.rejects(client.automationRequest('/x', 'GET'), /administrator token/)
  reply = json(null, 500)
  await assert.rejects(client.automationRequest('/x', 'GET'), /returned HTTP 500/)
  reply = json({ message: 'Message malformed' }, 400)
  await assert.rejects(client.automationRequest('/x', 'POST', {}), /Message malformed/)
})

test('unreachable automation API errors explain time-outs and CORS', async (t) => {
  const { client } = setup(t)
  await client.connect()
  const originalLocation = Object.getOwnPropertyDescriptor(globalThis, 'location')
  t.after(() => {
    if (originalLocation) Object.defineProperty(globalThis, 'location', originalLocation)
    else delete globalThis.location
  })

  let failure
  mockFetch(t, () => { throw failure })
  failure = Object.assign(new Error('timeout'), { name: 'TimeoutError' })
  await assert.rejects(client.automationRequest('/x', 'GET'), /did not respond to the automation request in time/)

  failure = new TypeError('fetch failed')
  delete globalThis.location
  await assert.rejects(client.automationRequest('/x', 'GET'), /Check the server address and connection/)

  globalThis.location = { origin: 'http://panel.local:5173', hostname: 'panel.local' }
  await assert.rejects(client.automationRequest('/x', 'GET'), /Allow http:\/\/panel\.local:5173 in Home Assistant’s CORS settings/)

  globalThis.location = { origin: 'https://ha.example:8123', hostname: 'ha.example' }
  await assert.rejects(client.automationRequest('/x', 'GET'), /Check the server address and connection/)
})

test('an automation request is refused when the connection drops while fetching the token', async (t) => {
  let client
  const setupResult = setup(t, {}, {
    token: async () => {
      if (client?.connected) client.closeSocket(new Error('closed'))
      return 'token'
    },
  })
  client = setupResult.client
  await client.connect()
  await assert.rejects(client.automationRequest('/x', 'GET'), /disconnected/)
})
