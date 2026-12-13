import assert from 'node:assert/strict'
import { test } from 'node:test'
import { installDom, settle, mount, click, setValue, $, $$ } from './support/dom-env.js'
import { installFakeWebSocket } from './support/fake-websocket.js'

installDom()
const { store } = await import('../src/store.js')
const { t: tr } = await import('../src/i18n.js')
const { App } = await import('../src/App.js')
const { HomePage } = await import('../src/components/home-page.js')
const { ConnectionDialog } = await import('../src/components/connection-dialog.js')
const { SettingsPage } = await import('../src/components/settings-page.js')

// Serves hapanel.config.json (or a 404) and an empty Yr forecast.
function serveConfig(t, config) {
  const original = globalThis.fetch
  t.after(() => { globalThis.fetch = original })
  globalThis.fetch = async (url) => {
    if (String(url).includes('hapanel.config.json')) {
      return config ? Response.json(config) : new Response('', { status: 404 })
    }
    return Response.json({ properties: { timeseries: [] } })
  }
}

function connectedHa(t, handlers = {}) {
  const ws = installFakeWebSocket({
    get_states: [{ entity_id: 'light.stue', state: 'on', attributes: { friendly_name: 'Stue' } }],
    get_config: {},
    ...handlers,
  })
  t.after(() => ws.restore())
  return ws
}

async function startApp(t) {
  const app = mount(App())
  t.after(async () => {
    app._cleanup()
    store.disconnect()
    await settle()
  })
  await settle(8)
  return app
}

test('the home page links to each section and to settings', async (t) => {
  t.after(async () => { store.navigate('home'); await settle() })
  const page = mount(HomePage())
  assert.deepEqual($$(page, '.home-menu-card strong').map((item) => item.textContent), [tr('menu.weather'), tr('menu.lighting'), tr('menu.hvac')])
  click($$(page, '.home-menu-card')[1])
  assert.equal(store.currentView, 'lights')
  click($(page, '.home-settings-btn'))
  assert.equal(store.currentView, 'settings')
})

test('the connection dialog prefills the address and connects with the token', async (t) => {
  const ws = connectedHa(t)
  t.after(async () => { store.disconnect(); await settle() })
  const dialog = mount(ConnectionDialog({}, 'http://saved.local:8123', 'Earlier failure'))
  t.after(() => dialog._cleanup())
  assert.equal($(dialog, '#ha-url').value, 'http://saved.local:8123')
  assert.equal($(dialog, '#conn-error').textContent, 'Earlier failure')
  assert.equal($(dialog, '#conn-error').style.display, 'block')

  const form = $(dialog, '#conn-form')
  form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
  assert.equal(ws.sockets.length, 0, 'nothing happens without a token')

  setValue($(dialog, '#ha-url'), ' https://ha.example:8123 ')
  setValue($(dialog, '#ha-token'), ' secret ')
  form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
  assert.equal($(dialog, '#conn-btn').disabled, true)
  assert.equal($(dialog, '#conn-btn').textContent, tr('connection.connecting'))
  await settle()
  assert.equal(store.connected, true)
  assert.equal(ws.last.url, 'wss://ha.example:8123/api/websocket')
  assert.equal(ws.last.sent[0].access_token, 'secret')
  assert.equal($(dialog, '#ha-token').value, '', 'the token is cleared after connecting')
  assert.equal($(dialog, '#conn-error').style.display, 'none')
})

test('a failed manual connection shows the error in the dialog', async (t) => {
  connectedHa(t, { auth: 'auth_invalid' })
  const dialog = mount(ConnectionDialog({ serverUrl: 'https://ha.example:8123', accessToken: 'bad' }, '', ''))
  t.after(() => dialog._cleanup())
  assert.equal($(dialog, '#ha-token').value, 'bad', 'the configured token is prefilled')
  $(dialog, '#conn-form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
  await settle()
  assert.equal($(dialog, '#conn-error').textContent, 'Invalid Home Assistant token')
  assert.equal($(dialog, '#conn-btn').disabled, false)
  assert.equal($(dialog, '#ha-token').value, 'bad', 'the token is kept so it can be corrected')
})

test('without a configuration the app asks for a connection', async (t) => {
  serveConfig(t, null)
  const app = await startApp(t)
  assert.ok($(app, '.connection-overlay #conn-form'), 'the connection form is shown')
  assert.equal($(app, '.app-header'), null)
})

test('an invalid configuration file is reported with a retry button', async (t) => {
  const original = globalThis.fetch
  t.after(() => { globalThis.fetch = original })
  globalThis.fetch = async () => new Response('{not json', { status: 200 })
  const app = await startApp(t)
  assert.equal($(app, '.connection-dialog [role=status]').textContent, 'hapanel.config.json must contain valid JSON')
  assert.equal($(app, '.connection-dialog .btn-primary').textContent, tr('connection.retry'))
})

test('with a configured server the app connects and shows the header, tabs and home page', async (t) => {
  serveConfig(t, { serverUrl: 'https://ha.example:8123', accessToken: 'token' })
  const ws = connectedHa(t)
  const app = await startApp(t)
  assert.equal(ws.sockets.length, 1)
  assert.equal(store.connected, true)
  assert.equal($(app, '.header-title').textContent, tr('app.home'))
  assert.deepEqual($$(app, '.seg-btn').map((button) => button.textContent.trim()), [tr('app.weather'), tr('app.lighting'), tr('app.hvac')])
  assert.ok($(app, '.home-page'))

  click($$(app, '.seg-btn')[2])
  await settle()
  assert.equal(store.currentView, 'thermostats')
  assert.equal($(app, '.header-title').textContent, tr('app.hvac'))
  assert.ok($(app, '.seg-btn.active').textContent.includes(tr('app.hvac')))

  click($(app, '.header-back'))
  await settle()
  assert.equal(store.currentView, 'home', 'back goes home from a section')
  click($(app, '.header-back'))
  await settle()
  assert.equal(store.connected, false, 'back on the home page disconnects')
  assert.ok($(app, '.connection-overlay'))
})

test('the connection dot is green or red and its tooltip shows the last update', async (t) => {
  serveConfig(t, { serverUrl: 'https://ha.example:8123', accessToken: 'token' })
  const ws = connectedHa(t)
  const app = await startApp(t)
  const status = $(app, '.app-header .connection-status')
  const dot = $(status, '.connection-dot')
  const tooltip = $(status, '.connection-tooltip')
  assert.equal(status.classList.contains('offline'), false)
  assert.equal(dot.getAttribute('aria-label'), tr('app.online'))
  assert.equal(tooltip.hidden, true)

  click(dot)
  assert.equal(tooltip.hidden, false)
  assert.equal(dot.getAttribute('aria-expanded'), 'true')
  const [state, last] = tooltip.textContent.split('\n')
  assert.equal(state, tr('app.online'))
  assert.match(last, /^Last device update \d{2}\/\d{2}\/\d{4}, \d{2}:\d{2}$/)
  click(dot)
  assert.equal(tooltip.hidden, true, 'a second click closes it')

  click(dot)
  document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
  assert.equal(tooltip.hidden, true, 'a press elsewhere closes it')

  ws.last.close()
  await settle()
  assert.equal(status.classList.contains('offline'), true, 'the dot turns red while reconnecting')
  assert.equal(dot.getAttribute('aria-label'), tr('app.reconnecting'))
})

test('the tooltip closes by itself after five seconds', async (t) => {
  serveConfig(t, { serverUrl: 'https://ha.example:8123', accessToken: 'token' })
  connectedHa(t)
  const app = await startApp(t)
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const dot = $(app, '.connection-dot')
  click(dot)
  t.mock.timers.tick(4999)
  assert.equal($(app, '.connection-tooltip').hidden, false)
  t.mock.timers.tick(1)
  assert.equal($(app, '.connection-tooltip').hidden, true)
  t.mock.timers.reset()
})

test('the header date has no year and Norwegian uses a 24-hour clock', async (t) => {
  serveConfig(t, { serverUrl: 'https://ha.example:8123', accessToken: 'token' })
  connectedHa(t)
  t.after(async () => { store.language = 'english'; await settle() })
  store.language = 'norwegian'
  const app = await startApp(t)
  const date = $(app, '.header-date').textContent
  const now = new Date()
  assert.equal(date, now.toLocaleDateString('nb-NO', { weekday: 'long', month: 'long', day: 'numeric' }))
  assert.ok(!date.includes(String(now.getFullYear())), 'no year in the date')
  assert.match($(app, '.header-time').textContent, /^([01]\d|2[0-3]):[0-5]\d$/)
  assert.equal($(app, '.header-title').textContent, 'Hjem')

  store.language = 'english'
  await settle()
  assert.equal($(app, '.header-title').textContent, 'Home', 'changing language re-renders the app')
})

// Settings page

async function settingsPage(t) {
  const page = mount(SettingsPage())
  t.after(async () => { store.navigate('home'); await settle() })
  return page
}

test('language and unit buttons update the store and show the active choice', async (t) => {
  t.after(async () => { store.language = 'english'; store.units = 'metric'; await settle() })
  const page = await settingsPage(t)
  click($(page, '[data-setting=units][data-value=imperial]'))
  assert.equal(store.units, 'imperial')
  assert.ok($(page, '[data-setting=units][data-value=imperial]').classList.contains('active'))
  click($(page, '[data-setting=language][data-value=norwegian]'))
  assert.equal(store.language, 'norwegian')
  assert.equal($(page, '.wall-settings [type=submit]').textContent, tr('wall.save'), 'the page re-renders in Norwegian')
  assert.equal(tr('wall.save'), 'Lagre veggpanelinnstillinger')
})

test('wall panel settings accept 24-hour times and block auto-return while edited', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  t.after(async () => { store.setWallPanel({ nightDimming: false, nightStart: '22:00', nightEnd: '07:00', homeAfter: 0 }); await settle() })
  const page = await settingsPage(t)
  const form = $(page, '.wall-settings')
  assert.equal(form.elements.nightStart.type, 'text', 'not a locale-dependent time picker')
  assert.equal(form.elements.nightStart.disabled, !store.wallPanel.nightDimming)

  form.elements.nightDimming.checked = true
  form.elements.nightDimming.dispatchEvent(new Event('change', { bubbles: true }))
  assert.equal(form.elements.nightStart.disabled, false)
  setValue(form.elements.nightStart, '21:30')
  setValue(form.elements.nightEnd, '6:45')
  setValue(form.elements.homeAfter, '15')
  assert.equal(page._canAutoReturn(), false, 'unsaved wall panel changes block auto-return')

  setValue(form.elements.nightEnd, '6:45')
  assert.equal(form.elements.nightEnd.checkValidity(), true)
  setValue(form.elements.nightStart, '24:00')
  assert.equal(form.elements.nightStart.checkValidity(), false)
  setValue(form.elements.nightStart, '21:30')

  form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
  assert.deepEqual(store.wallPanel, { nightDimming: true, nightStart: '21:30', nightEnd: '06:45', homeAfter: 15 })
  assert.equal(store.toast, tr('wall.saved'))
  assert.equal(page._canAutoReturn(), true)
  t.mock.timers.reset()
})

test('weather places and rooms can be removed and plan positions edited', async (t) => {
  const before = { weatherLocations: store.weatherLocations.map(({ name, lat, lon, isHome }) => ({ name, lat, lon, isHome })), rooms: store.rooms }
  t.after(async () => { store.applySettings(before); await settle() })
  store.applySettings({
    weatherLocations: [{ name: 'Oslo <hjem>', lat: 59.91, lon: 10.75, isHome: true }, { name: 'Bergen', lat: 60.39, lon: 5.32 }],
    rooms: [{ name: 'Stue', entityIds: { 'light.stue': { x: 10 } } }, { name: 'Bad', entityIds: {} }],
  })
  const page = await settingsPage(t)
  assert.deepEqual($$(page, '.loc-list-item:not(.room-item) .loc-list-name').map((item) => item.firstChild.textContent.trim()), ['Oslo <hjem>', 'Bergen'])
  assert.equal($$(page, '.loc-delete-btn[data-index]').length, 1, 'the home place cannot be deleted')
  click($(page, '.loc-delete-btn[data-index]'))
  assert.deepEqual(store.weatherLocations.map(({ name }) => name), ['Oslo <hjem>'])

  const x = $(page, '.bp-pos-x[data-entity="light.stue"]')
  assert.equal(x.value, '10')
  setValue($(page, '.bp-pos-y[data-entity="light.stue"]'), '150', 'change')
  setValue(x, 'abc', 'change')
  assert.deepEqual(store.rooms[0].entityIds['light.stue'], { x: 10, y: 100 })

  click($$(page, '[data-room-index]')[1])
  assert.deepEqual(store.rooms.map(({ name }) => name), ['Stue'])
})

test('server export and import report success and failure', async (t) => {
  const page = await settingsPage(t)
  click($(page, '#export-server-btn'))
  await settle()
  assert.equal($(page, '#server-msg').textContent, 'Not connected')

  const ws = connectedHa(t, { 'frontend/get_user_data': { value: { units: 'imperial' } } })
  t.after(async () => { store.units = 'metric'; store.disconnect(); await settle() })
  await store.connect('https://ha.example:8123', 'token')
  click($(page, '#export-server-btn'))
  await settle()
  assert.equal($(page, '#server-msg').textContent, 'Settings saved to server.')
  assert.equal(ws.last.sent.at(-1).type, 'frontend/set_user_data')
  click($(page, '#import-server-btn'))
  await settle()
  assert.equal(store.units, 'imperial')
  assert.equal($(page, '#server-msg').textContent, 'Settings loaded from server.')
})

// Answers shell_command.hapanel_* like Home Assistant does with return_response.
function shellAnswer(stdout, stderr = '') {
  return { context: {}, response: { stdout, stderr, returncode: 0 } }
}

test('checking for updates and installing one runs the Home Assistant update commands', async (t) => {
  const calls = []
  let checkAnswer = shellAnswer(JSON.stringify({ ok: true, installed: '1.0.1', latest: '1.0.2', available: true }))
  connectedHa(t, {
    call_service: (message) => {
      calls.push(message)
      if (message.service === 'hapanel_check') return checkAnswer
      return shellAnswer(JSON.stringify({ ok: true, installed: '1.0.2', latest: '1.0.2', available: false }))
    },
  })
  t.after(async () => { store.disconnect(); await settle() })
  await store.connect('https://ha.example:8123', 'token')
  let reloads = 0
  const page = mount(SettingsPage({ reload: () => { reloads += 1 }, reloadDelay: 0 }))
  t.after(async () => { store.navigate('home'); await settle() })

  assert.equal($(page, '#update-install-btn').hidden, true)
  click($(page, '#update-check-btn'))
  assert.equal($(page, '#update-msg').textContent, tr('update.checking'))
  assert.equal($(page, '#update-check-btn').disabled, true, 'busy while checking')
  await settle()
  assert.deepEqual(calls.map(({ domain, service, return_response }) => [domain, service, return_response]), [['shell_command', 'hapanel_check', true]])
  assert.equal($(page, '#update-msg').textContent, tr('update.available', { version: '1.0.2', installed: '1.0.1' }))
  assert.equal($(page, '#update-check-btn').disabled, false)
  const install = $(page, '#update-install-btn')
  assert.equal(install.hidden, false)
  assert.equal(install.textContent, tr('update.install', { version: '1.0.2' }))

  click(install)
  assert.equal($(page, '#update-msg').textContent, tr('update.installing', { version: '1.0.2' }))
  await settle()
  assert.equal(calls.at(-1).service, 'hapanel_update')
  assert.equal($(page, '#update-msg').textContent, tr('update.installed', { version: '1.0.2' }))
  assert.equal(install.hidden, true)
  await settle()
  assert.equal(reloads, 1, 'the panel reloads to start the new version')

  assert.equal($(page, '#update-check-btn').disabled, true, 'nothing more to do until the reload')

  checkAnswer = shellAnswer(JSON.stringify({ ok: true, installed: '1.0.2', latest: '1.0.2', available: false }))
  const fresh = mount(SettingsPage({ reload: () => assert.fail('nothing to install'), reloadDelay: 0 }))
  click($(fresh, '#update-check-btn'))
  await settle()
  assert.equal($(fresh, '#update-msg').textContent, tr('update.latest', { version: '1.0.2' }))
  assert.equal($(fresh, '#update-install-btn').hidden, true)
})

test('update errors are shown, including when the update commands are not set up', async (t) => {
  let answer = () => { throw new Error('Action shell_command.hapanel_check not found') }
  connectedHa(t, { call_service: (message) => answer(message) })
  t.after(async () => { store.disconnect(); await settle() })
  const page = mount(SettingsPage({ reload: () => assert.fail('no reload after a failure'), reloadDelay: 0 }))
  t.after(async () => { store.navigate('home'); await settle() })
  const check = async () => {
    click($(page, '#update-check-btn'))
    await settle()
    return $(page, '#update-msg').textContent
  }

  assert.equal(await check(), tr('update.failed', { error: tr('app.command_offline') }), 'offline')
  await store.connect('https://ha.example:8123', 'token')
  assert.equal(await check(), tr('update.not_configured'))
  answer = () => shellAnswer(JSON.stringify({ ok: false, error: 'GitHub rejected the token (401)' }))
  assert.equal(await check(), tr('update.failed', { error: 'GitHub rejected the token (401)' }))
  answer = () => shellAnswer('', 'python3: can\'t open file')
  assert.equal(await check(), tr('update.failed', { error: 'python3: can\'t open file' }))
  answer = () => shellAnswer('garbage')
  assert.equal(await check(), tr('update.failed', { error: tr('update.bad_answer') }))
  assert.equal($(page, '#update-check-btn').disabled, false)

  answer = (message) => message.service === 'hapanel_check'
    ? shellAnswer(JSON.stringify({ ok: true, installed: '', latest: '1.0.2', available: true }))
    : shellAnswer(JSON.stringify({ ok: false, error: 'The release file has no index.html' }))
  assert.equal(await check(), tr('update.available', { version: '1.0.2', installed: '?' }))
  click($(page, '#update-install-btn'))
  await settle()
  assert.equal($(page, '#update-msg').textContent, tr('update.failed', { error: 'The release file has no index.html' }))
  assert.equal($(page, '#update-install-btn').disabled, false, 'the install can be tried again')
  assert.equal($(page, '#update-check-btn').disabled, false)
})

test('importing a settings file applies it or shows an error', async (t) => {
  t.after(async () => { store.units = 'metric'; await settle() })
  const page = await settingsPage(t)
  const pick = async (content) => {
    const input = $(page, '#import-file')
    Object.defineProperty(input, 'files', { configurable: true, value: [new File([content], 'settings.json', { type: 'application/json' })] })
    input.dispatchEvent(new Event('change', { bubbles: true }))
    await settle()
  }
  await pick('{broken')
  assert.match(page.textContent, /Failed to parse settings file\./)
  await pick(JSON.stringify({ units: 'imperial' }))
  assert.equal(store.units, 'imperial')
  assert.doesNotMatch(page.textContent, /Failed to parse settings file\./)
})
