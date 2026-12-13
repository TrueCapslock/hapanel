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
const text = (element) => element?.textContent.replace(/\s+/g, ' ').trim()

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

// Opens the settings page on one section. The open section is remembered, so each test chooses its own.
function settingsPage(t, section = 'general', options) {
  const root = document.createElement('div')
  root.id = 'app-root'
  const page = SettingsPage(options)
  root.appendChild(page)
  mount(root)
  t.after(async () => { page._cleanup(); store.dismissToast(); store.navigate('home'); await settle() })
  click($(page, `[data-section="${section}"]`))
  return page
}

const sectionTitle = (page) => $(page, '.settings-content > h2').textContent

test('the settings menu lists the sections, opens one at a time and remembers the last one', async (t) => {
  const page = settingsPage(t, 'general')
  assert.deepEqual($$(page, '.settings-nav-item').map((item) => item.textContent.trim().split(/\s+/).slice(1).join(' ')), [
    'general', 'wall', 'weather', 'rooms', 'connection', 'backup', 'about',
  ].map((id) => tr(`settings.${id}`)))
  assert.equal(sectionTitle(page), tr('settings.general'))
  assert.equal($(page, '.settings-nav-item.active').dataset.section, 'general')

  click($(page, '[data-section="backup"]'))
  assert.equal(sectionTitle(page), tr('settings.backup'))
  assert.equal($(page, '[aria-current="page"]').dataset.section, 'backup')
  assert.equal($(page, '[data-setting]'), null, 'only the open section is shown')

  const again = mount(SettingsPage())
  t.after(() => again._cleanup())
  assert.equal(sectionTitle(again), tr('settings.backup'), 'a new settings page opens the last section')
})

test('language and unit buttons update the store and show the active choice', async (t) => {
  t.after(async () => { store.language = 'english'; store.units = 'metric'; await settle() })
  const page = settingsPage(t, 'general')
  click($(page, '[data-setting=units][data-value=imperial]'))
  assert.equal(store.units, 'imperial')
  assert.ok($(page, '[data-setting=units][data-value=imperial]').classList.contains('active'))
  click($(page, '[data-setting=language][data-value=norwegian]'))
  assert.equal(store.language, 'norwegian')
  assert.equal(sectionTitle(page), 'Generelt', 'the page re-renders in Norwegian')
  assert.equal($(page, '.settings-nav').getAttribute('aria-label'), tr('settings.sections'))
})

test('wall panel settings accept 24-hour times and show Save only while edited', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  t.after(async () => { store.setWallPanel({ nightDimming: false, nightStart: '22:00', nightEnd: '07:00', homeAfter: 0 }); await settle() })
  const page = settingsPage(t, 'wall')
  const form = $(page, '.wall-settings')
  const save = $(form, '.settings-save')
  assert.equal(save.hidden, true, 'nothing to save yet')
  assert.equal(form.elements.nightStart.type, 'text', 'not a locale-dependent time picker')
  assert.equal(form.elements.nightStart.disabled, !store.wallPanel.nightDimming)

  form.elements.nightDimming.checked = true
  form.elements.nightDimming.dispatchEvent(new Event('change', { bubbles: true }))
  assert.equal(form.elements.nightStart.disabled, false)
  setValue(form.elements.nightStart, '21:30')
  setValue(form.elements.nightEnd, '6:45')
  setValue(form.elements.homeAfter, '15')
  assert.equal(save.hidden, false, 'Save appears after a change')
  assert.equal(page._canAutoReturn(), false, 'unsaved wall panel changes block auto-return')

  assert.equal(form.elements.nightEnd.checkValidity(), true)
  setValue(form.elements.nightStart, '24:00')
  assert.equal(form.elements.nightStart.checkValidity(), false)
  setValue(form.elements.nightStart, '21:30')

  form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
  assert.deepEqual(store.wallPanel, { nightDimming: true, nightStart: '21:30', nightEnd: '06:45', homeAfter: 15 })
  assert.equal(store.toast, tr('wall.saved'))
  assert.equal(save.hidden, true)
  assert.equal(page._canAutoReturn(), true)
  t.mock.timers.reset()
})

function keepPlacesAndRooms(t) {
  const before = { weatherLocations: store.weatherLocations.map(({ name, lat, lon, isHome }) => ({ name, lat, lon, isHome })), rooms: store.rooms }
  t.after(async () => { store.applySettings(before); await settle() })
}

test('weather places are listed, removed with undo, and added with the location picker', async (t) => {
  keepPlacesAndRooms(t)
  store.applySettings({ weatherLocations: [{ name: 'Oslo <hjem>', lat: 59.91, lon: 10.75, isHome: true }, { name: 'Bergen', lat: 60.39, lon: 5.32 }, { name: 'Tromsø', lat: 69.65, lon: 18.96 }] })
  const page = settingsPage(t, 'weather')
  const names = () => $$(page, '.loc-list-name').map((item) => item.firstChild.textContent.trim())
  assert.deepEqual(names(), ['Oslo <hjem>', 'Bergen', 'Tromsø'])
  assert.equal(text($(page, '.loc-home-badge')), tr('settings.home_badge'))
  assert.equal($$(page, '.loc-delete-btn[data-index]').length, 2, 'the home place cannot be deleted')

  click($$(page, '.loc-delete-btn[data-index]')[0])
  await settle()
  assert.deepEqual(names(), ['Oslo <hjem>', 'Tromsø'])
  assert.equal(store.toast, tr('settings.place_deleted', { name: 'Bergen' }))
  assert.equal(store.toastAction.label, tr('settings.undo'))
  store.toastAction.run()
  await settle()
  assert.deepEqual(names(), ['Oslo <hjem>', 'Bergen', 'Tromsø'], 'undo puts the place back where it was')

  click($(page, '#add-place-btn'))
  assert.ok(document.querySelector('#app-root .location-picker'), 'the same picker as on the weather page opens')
  click(document.querySelector('#loc-cancel'))
  assert.equal(document.querySelector('.location-picker'), null)
})

test('rooms show their device count without position fields and are removed with undo', async (t) => {
  keepPlacesAndRooms(t)
  store.applySettings({ rooms: [{ name: 'Stue', entityIds: { 'light.stue': { x: 10, y: 20 }, 'light.tak': {} } }, { name: 'Bad', entityIds: { 'light.bad': {} } }, { name: 'Bod', entityIds: {} }] })
  const page = settingsPage(t, 'rooms')
  assert.deepEqual($$(page, '.room-item').map((row) => `${text($(row, '.loc-list-name'))} – ${text($(row, '.loc-list-coords'))}`),
    ['Stue – 2 devices', 'Bad – 1 device', 'Bod – 0 devices'])
  assert.equal($(page, 'input'), null, 'positions are edited on the floor plan, not here')
  assert.equal(text($$(page, '.settings-note').at(-1)), tr('settings.rooms_hint'))
  assert.equal($$(page, '[data-room-index]')[1].getAttribute('aria-label'), tr('settings.delete_room', { name: 'Bad' }))

  click($$(page, '[data-room-index]')[0])
  await settle()
  assert.deepEqual(store.rooms.map(({ name }) => name), ['Bad', 'Bod'])
  assert.equal(store.toast, tr('settings.room_deleted', { name: 'Stue' }))
  store.toastAction.run()
  await settle()
  assert.deepEqual(store.rooms.map(({ name }) => name), ['Stue', 'Bad', 'Bod'])
  assert.deepEqual(store.rooms[0].entityIds['light.stue'], { x: 10, y: 20 }, 'undo keeps the plan positions')
  assert.equal($$(page, '.room-item').length, 3)

  store.setRooms([])
  await settle()
  assert.equal(text($(page, '.settings-note')), tr('settings.no_rooms'))
})

test('the connection section shows the server and status and can disconnect', async (t) => {
  const page = settingsPage(t, 'connection')
  assert.equal(text($(page, '.conn-status')), tr('settings.offline'))
  assert.ok($(page, '.conn-status').classList.contains('offline'))
  assert.equal(text($(page, '.conn-last')), tr('settings.never'))

  connectedHa(t)
  t.after(async () => { store.disconnect(); await settle() })
  await store.connect('https://ha.example:8123', 'token')
  await settle()
  assert.equal(text($(page, '.conn-server')), 'https://ha.example:8123')
  assert.equal(text($(page, '.conn-status')), tr('settings.online'))
  assert.notEqual(text($(page, '.conn-last')), tr('settings.never'))

  let asked = 0
  page.addEventListener('hapanel:disconnect', () => { asked += 1 })
  click($(page, '#disconnect-btn'))
  assert.equal(asked, 1, 'the app is asked to disconnect, so it can also end a browser login')
})

test('the app disconnects when a page asks and shows toast buttons that run once', async (t) => {
  serveConfig(t, { serverUrl: 'https://ha.example:8123', accessToken: 'token' })
  connectedHa(t)
  // Like main.js: the toast App adds to <body> must stay, so the app is added next to it.
  document.body.replaceChildren()
  const app = App()
  document.body.prepend(app)
  t.after(async () => { app._cleanup(); store.disconnect(); await settle() })
  await settle(8)
  assert.equal(store.connected, true)

  let undone = 0
  store.showToast('Bergen removed.', 6000, { label: 'Undo', run: () => { undone += 1 } })
  await settle()
  const toast = document.querySelector('.toast')
  assert.ok(toast.classList.contains('visible') && toast.classList.contains('has-action'))
  assert.equal(toast.firstChild.textContent, 'Bergen removed.')
  const button = toast.querySelector('.toast-action')
  store.updateEntity('light.stue', { entity_id: 'light.stue', state: 'off', attributes: {} })
  await settle()
  assert.equal(toast.querySelector('.toast-action'), button, 'other updates do not rebuild the button')
  click(button)
  await settle()
  assert.equal(undone, 1)
  assert.equal(store.toast, null)
  assert.ok(!toast.classList.contains('visible'))

  store.showToast('Plain')
  await settle()
  assert.equal(toast.querySelector('.toast-action'), null)
  assert.ok(!toast.classList.contains('has-action'))

  $(app, '.page').dispatchEvent(new CustomEvent('hapanel:disconnect', { bubbles: true }))
  await settle()
  assert.equal(store.connected, false)
})

test('server backup reports success and failure in the chosen language', async (t) => {
  const page = settingsPage(t, 'backup')
  click($(page, '#export-server-btn'))
  assert.equal($(page, '#server-msg').textContent, tr('settings.saving'))
  await settle()
  assert.equal($(page, '#server-msg').textContent, tr('settings.not_connected'))
  assert.ok($(page, '#server-msg').classList.contains('error'))

  let saved = null
  const ws = connectedHa(t, {
    'frontend/get_user_data': () => ({ value: saved }),
    'frontend/set_user_data': (message) => { saved = message.value },
  })
  t.after(async () => { store.units = 'metric'; store.disconnect(); await settle() })
  await store.connect('https://ha.example:8123', 'token')
  click($(page, '#import-server-btn'))
  await settle()
  assert.equal($(page, '#server-msg').textContent, tr('settings.no_server_settings'))

  store.units = 'imperial'
  click($(page, '#export-server-btn'))
  await settle()
  assert.equal($(page, '#server-msg').textContent, tr('settings.saved_server'))
  assert.ok($(page, '#server-msg').classList.contains('ok'))
  assert.equal(ws.last.sent.at(-1).type, 'frontend/set_user_data')
  store.units = 'metric'
  click($(page, '#import-server-btn'))
  await settle()
  assert.equal(store.units, 'imperial')
  assert.equal($(page, '#server-msg').textContent, tr('settings.loaded_server'))
})

test('importing a settings file applies it or shows an error', async (t) => {
  t.after(async () => { store.units = 'metric'; await settle() })
  const page = settingsPage(t, 'backup')
  const pick = async (content) => {
    const input = $(page, '#import-file')
    Object.defineProperty(input, 'files', { configurable: true, value: [new File([content], 'settings.json', { type: 'application/json' })] })
    input.dispatchEvent(new Event('change', { bubbles: true }))
    await settle()
  }
  await pick('{broken')
  assert.equal($(page, '#server-msg').textContent, tr('settings.bad_file'))
  await pick(JSON.stringify({ units: 'imperial' }))
  assert.equal(store.units, 'imperial')
  assert.equal($(page, '#server-msg').textContent, tr('settings.loaded_file'))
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
  const page = settingsPage(t, 'about', { reload: () => { reloads += 1 }, reloadDelay: 0 })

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
  assert.equal(page._canAutoReturn(), false, 'the panel stays on the page while installing')
  click($(page, '[data-section="general"]'))
  assert.equal(sectionTitle(page), tr('settings.about'), 'the section stays open while installing')
  await settle()
  assert.equal(calls.at(-1).service, 'hapanel_update')
  assert.equal($(page, '#update-msg').textContent, tr('update.installed', { version: '1.0.2' }))
  assert.equal(install.hidden, true)
  await settle()
  assert.equal(reloads, 1, 'the panel reloads to start the new version')
  assert.equal($(page, '#update-check-btn').disabled, true, 'nothing more to do until the reload')

  checkAnswer = shellAnswer(JSON.stringify({ ok: true, installed: '1.0.2', latest: '1.0.2', available: false }))
  let manualReloads = 0
  const fresh = mount(SettingsPage({ reload: () => { manualReloads += 1 }, reloadDelay: 0 }))
  t.after(() => fresh._cleanup())
  click($(fresh, '#update-check-btn'))
  await settle()
  assert.equal($(fresh, '#update-msg').textContent, tr('update.latest', { version: '1.0.2' }))
  assert.equal($(fresh, '#update-install-btn').hidden, true)
  click($(fresh, '#refresh-btn'))
  assert.equal(manualReloads, 1, 'Reload panel reloads at once')
  assert.equal(text($(fresh, '#refresh-btn')), tr('settings.reload_app'))
})

test('update errors are shown, including when the update commands are not set up', async (t) => {
  let answer = () => { throw new Error('Action shell_command.hapanel_check not found') }
  connectedHa(t, { call_service: (message) => answer(message) })
  t.after(async () => { store.disconnect(); await settle() })
  const page = settingsPage(t, 'about', { reload: () => assert.fail('no reload after a failure'), reloadDelay: 0 })
  const check = async () => {
    click($(page, '#update-check-btn'))
    await settle()
    return $(page, '#update-msg').textContent
  }

  assert.equal(await check(), tr('update.failed', { error: tr('app.command_offline') }), 'offline')
  assert.ok($(page, '#update-msg').classList.contains('error'))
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
  assert.equal(page._canAutoReturn(), true)
})
