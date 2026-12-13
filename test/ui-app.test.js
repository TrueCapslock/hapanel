import assert from 'node:assert/strict'
import { test } from 'node:test'
import { installDom, settle, mount, click, setValue, layout, $, $$ } from './support/dom-env.js'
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
  assert.equal($(dialog, '#conn-error').textContent, 'Earlier failure', 'other errors stay in the general box')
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
  assert.equal($(dialog, '#token-error').textContent, tr('connection.bad_token'), 'the error is shown under the token field')
  assert.equal($(dialog, '#token-error').hidden, false)
  assert.equal($(dialog, '#ha-token').getAttribute('aria-invalid'), 'true')
  assert.equal($(dialog, '#url-error').hidden, true)
  assert.equal($(dialog, '#url-hint').hidden, true)
  assert.equal($(dialog, '#conn-error').style.display, 'none')
  assert.equal($(dialog, '#conn-btn').disabled, false)
  assert.equal($(dialog, '#ha-token').value, 'bad', 'the token is kept so it can be corrected')

  setValue($(dialog, '#ha-token'), 'better')
  assert.equal($(dialog, '#token-error').hidden, true, 'editing the token hides its error')
  assert.equal($(dialog, '#ha-token').getAttribute('aria-invalid'), 'false')
})

test('an address that does not answer is reported under the server URL with the https and port hint', async (t) => {
  const ws = connectedHa(t, { auth: 'silent' })
  t.after(async () => { store.disconnect(); await settle() })
  const dialog = mount(ConnectionDialog({}, 'http://homeassistant.local:8123', ''))
  t.after(() => dialog._cleanup())
  assert.equal($(dialog, '#url-hint').hidden, true, 'the address hint only appears after a failure')
  assert.equal(text($(dialog, '#token-hint')), tr('connection.token_hint'))

  setValue($(dialog, '#ha-url'), 'http://homeassistant.local:8123')
  setValue($(dialog, '#ha-token'), 'secret')
  $(dialog, '#conn-form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
  await settle()
  ws.last.close()
  await settle()
  assert.equal(store.error, 'Connection to Home Assistant closed')
  assert.equal($(dialog, '#url-error').textContent, 'Could not find Home Assistant at homeassistant.local:8123. Check the address, or try the IP address.')
  assert.equal($(dialog, '#url-error').hidden, false)
  assert.equal($(dialog, '#url-hint').hidden, false)
  assert.equal($(dialog, '#ha-url').getAttribute('aria-invalid'), 'true')
  assert.equal($(dialog, '#conn-error').style.display, 'none', 'not next to the Connect button')

  setValue($(dialog, '#ha-url'), 'http://192.168.1.10:8123')
  assert.equal($(dialog, '#url-error').hidden, true, 'editing the address hides the error and the hint')
  assert.equal($(dialog, '#url-hint').hidden, true)
})

test('the browser error Failed to fetch is shown as a readable address error, and a bad address is caught first', async (t) => {
  const dialog = mount(ConnectionDialog({ serverUrl: 'https://ha.example:8123' }, '', 'Failed to fetch'))
  t.after(() => dialog._cleanup())
  assert.equal($(dialog, '#url-error').textContent, tr('connection.unreachable', { host: 'ha.example:8123' }))
  assert.doesNotMatch(dialog.textContent, /Failed to fetch/)

  setValue($(dialog, '#ha-url'), 'not an address')
  click($(dialog, '#ha-login'))
  assert.equal($(dialog, '#url-error').textContent, tr('connection.invalid_url'))
  assert.equal(document.activeElement, $(dialog, '#ha-url'))
})

test('an automatic connection from the configuration shows the readable error and the address hint', async (t) => {
  serveConfig(t, { serverUrl: 'http://homeassistant.local:8123', accessToken: 'token' })
  const ws = connectedHa(t, { auth: 'silent' })
  const app = mount(App())
  t.after(async () => { app._cleanup(); store.disconnect(); await settle() })
  await settle(8)
  ws.last.close()
  await settle(8)
  assert.equal(text($(app, '.connection-dialog [role=status]')), tr('connection.unreachable', { host: 'homeassistant.local:8123' }))
  assert.equal(text($(app, '.connection-dialog .hint')), tr('connection.url_hint'))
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
  assert.equal($(app, '.header-back'), null, 'the home page has no back arrow')

  click($$(app, '.seg-btn')[2])
  await settle()
  assert.equal(store.currentView, 'thermostats')
  assert.equal($(app, '.header-title').textContent, tr('app.hvac'))
  assert.ok($(app, '.seg-btn.active').textContent.includes(tr('app.hvac')))

  assert.equal($(app, '.header-back').getAttribute('aria-label'), tr('app.back_home'))
  click($(app, '.header-back'))
  await settle()
  assert.equal(store.currentView, 'home', 'back goes home from a section')
  assert.equal($(app, '.header-back'), null, 'and the arrow is gone again')
  assert.equal(store.connected, true, 'going home does not disconnect')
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
  assert.equal($(dot, '.connection-label').textContent, tr('app.status_online'), 'the pill says Connected')
  assert.equal(tooltip.hidden, true)
  assert.deepEqual([...$(app, '.header-left').children].map((child) => child.className), ['header-title'], 'no back arrow on the home page')
  assert.deepEqual([...$(app, '.header-right').children].map((child) => child.className), ['header-date', 'connection-status'],
    'the date comes before the connection pill')
  assert.equal($(app, '.app-header').children[1].className, 'header-time', 'the clock is in the middle')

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
  assert.equal($(dot, '.connection-label').textContent, tr('app.status_offline'))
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
  assert.equal($(app, '.header-title').textContent, 'Hjemme')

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

test('wall panel settings are saved at once and accept only 24-hour times', async (t) => {
  t.after(async () => { store.setWallPanel({ nightDimming: false, nightStart: '22:00', nightEnd: '07:00', homeAfter: 0 }); await settle() })
  store.setWallPanel({ nightDimming: false, nightStart: '22:00', nightEnd: '07:00', homeAfter: 3 })
  const page = settingsPage(t, 'wall')
  const form = $(page, '.wall-settings')
  const toggle = $(form, '.settings-switch')
  const error = $(form, '.wall-time-error')
  assert.equal($(page, '.settings-save'), null, 'there is no Save button')
  assert.equal(form.elements.nightStart.type, 'text', 'not a locale-dependent time picker')
  assert.equal(toggle.getAttribute('role'), 'switch')
  assert.equal(toggle.getAttribute('aria-checked'), 'false')
  assert.equal(form.elements.nightStart.disabled, true, 'the times wait for night dimming')

  click(toggle)
  assert.equal(toggle.getAttribute('aria-checked'), 'true')
  assert.equal(store.wallPanel.nightDimming, true, 'saved at once')
  assert.equal(form.elements.nightStart.disabled, false)

  setValue(form.elements.nightStart, '24:00')
  assert.equal(page._canAutoReturn(), false, 'a time being typed blocks auto-return')
  setValue(form.elements.nightStart, '24:00', 'change')
  assert.equal(form.elements.nightStart.getAttribute('aria-invalid'), 'true')
  assert.equal(error.hidden, false)
  assert.equal(store.wallPanel.nightStart, '22:00', 'an invalid time is not saved')
  assert.equal(page._canAutoReturn(), false)

  setValue(form.elements.nightStart, '21:30', 'change')
  setValue(form.elements.nightEnd, '6:45', 'change')
  assert.equal(form.elements.nightEnd.value, '06:45', 'short times are padded')
  assert.equal(error.hidden, true)
  assert.equal(page._canAutoReturn(), true)

  const choices = () => $$(page, '[data-home-after]').map((btn) => `${text(btn)}${btn.classList.contains('active') ? '*' : ''}`)
  assert.deepEqual(choices(), [tr('wall.never'), '1 min', '3 min*', '5 min', '10 min', '30 min'], 'a saved value outside the choices is kept')
  click($(page, '[data-home-after="10"]'))
  assert.deepEqual(store.wallPanel, { nightDimming: true, nightStart: '21:30', nightEnd: '06:45', homeAfter: 10 })
  assert.equal($(page, '[data-home-after="10"]').getAttribute('aria-pressed'), 'true')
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
  assert.equal(text($(page, '.loc-list-coords')), '59.91° N, 10.75° E', 'coordinates with compass directions')
  assert.equal($$(page, '.loc-delete-btn[data-index]').length, 2, 'the home place cannot be deleted')

  click($$(page, '.loc-delete-btn[data-index]')[0])
  await settle()
  assert.deepEqual(names(), ['Oslo <hjem>', 'Tromsø'])
  assert.equal(store.toast, tr('settings.place_deleted', { name: 'Bergen' }))
  assert.equal(store.toastAction.label, tr('settings.undo'))
  store.toastAction.run()
  await settle()
  assert.deepEqual(names(), ['Oslo <hjem>', 'Bergen', 'Tromsø'], 'undo puts the place back where it was')

  const move = (index, direction) => $(page, `[data-place-move="${direction}"][data-index="${index}"]`)
  const saved = () => JSON.parse(localStorage.getItem('hapanel_settings')).weatherLocations
  assert.equal(move(0, -1), null, 'the home place has no arrows')
  assert.equal(move(0, 1), null)
  assert.equal(move(1, -1).disabled, true, 'nothing can go above the home place')
  assert.equal(move(2, 1).disabled, true)
  assert.equal(move(2, -1).getAttribute('aria-label'), tr('settings.move_up', { name: 'Tromsø' }))
  store.activeWeatherIndex = 2
  click(move(2, -1))
  assert.deepEqual(names(), ['Oslo <hjem>', 'Tromsø', 'Bergen'])
  assert.equal(store.activeWeatherLocation.name, 'Tromsø', 'the place shown on the weather page stays shown')
  assert.equal(document.activeElement, move(1, 1), 'below the home place the focus moves to the other arrow')
  store.moveWeatherLocation(1, -1)
  assert.deepEqual(names(), ['Oslo <hjem>', 'Tromsø', 'Bergen'], 'the store does not move a place above the home place either')
  assert.deepEqual(saved().map(({ name }) => name), ['Oslo <hjem>', 'Tromsø', 'Bergen'], 'the order is saved')

  const homeButton = $(page, '[data-home-index="2"]')
  assert.equal(homeButton.getAttribute('aria-label'), tr('settings.make_home', { name: 'Bergen' }))
  assert.equal($$(page, '[data-home-index]').length, 2, 'the home place has no home button')
  click(homeButton)
  await settle()
  assert.deepEqual(names(), ['Bergen', 'Oslo <hjem>', 'Tromsø'], 'the new home place moves to the top')
  assert.deepEqual(store.weatherLocations.map((loc) => loc.isHome), [true, false, false], 'there is only one home place')
  assert.equal(store.activeWeatherLocation.name, 'Tromsø')
  assert.equal(store.toast, tr('settings.home_set', { name: 'Bergen' }))
  assert.equal($$(page, '.loc-home-badge').length, 1)
  assert.equal($(page, '.loc-home .loc-list-name').firstChild.textContent.trim(), 'Bergen', 'the badge moves')
  assert.ok($(page, '[data-home-index="1"]'), 'the old home place can now be deleted or made home again')
  assert.ok($(page, '.loc-delete-btn[data-index="1"]'))
  assert.deepEqual(saved().map(({ name, isHome }) => `${name}${isHome ? '*' : ''}`), ['Bergen*', 'Oslo <hjem>', 'Tromsø'], 'the choice is saved')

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
    ['Stue – 2 devices', 'Bad – 1 device', `Bod – ${tr('settings.no_devices')}`])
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

test('rooms can be moved up and down, keeping their devices and the focus', async (t) => {
  keepPlacesAndRooms(t)
  store.applySettings({ rooms: [{ name: 'Stue', entityIds: { 'light.stue': { x: 10, y: 20 } } }, { name: 'Bad', entityIds: {} }, { name: 'Bod', entityIds: {} }] })
  const page = settingsPage(t, 'rooms')
  const order = () => store.rooms.map(({ name }) => name)
  const shown = () => $$(page, '.room-item .loc-list-name').map(text)
  const move = (index, direction) => $(page, `[data-room-move="${direction}"][data-index="${index}"]`)

  assert.equal(move(0, -1).disabled, true, 'the first room cannot move up')
  assert.equal(move(2, 1).disabled, true, 'the last room cannot move down')
  assert.equal(move(1, -1).getAttribute('aria-label'), tr('settings.move_up', { name: 'Bad' }))
  assert.equal(move(1, 1).getAttribute('aria-label'), tr('settings.move_down', { name: 'Bad' }))

  click(move(0, 1))
  assert.deepEqual(order(), ['Bad', 'Stue', 'Bod'])
  assert.deepEqual(shown(), ['Bad', 'Stue', 'Bod'])
  assert.equal(document.activeElement, move(1, 1), 'the focus follows the room')
  click(move(1, 1))
  assert.deepEqual(order(), ['Bad', 'Bod', 'Stue'])
  assert.equal(document.activeElement, move(2, -1), 'at the end the focus moves to the other arrow')
  assert.deepEqual(store.rooms[2].entityIds, { 'light.stue': { x: 10, y: 20 } }, 'devices and positions move with the room')

  click(move(1, -1))
  assert.deepEqual(order(), ['Bod', 'Bad', 'Stue'])
  click(move(0, -1))
  assert.deepEqual(order(), ['Bod', 'Bad', 'Stue'], 'a disabled arrow does nothing')
  await settle()
  assert.deepEqual(shown(), ['Bod', 'Bad', 'Stue'])
  assert.deepEqual(JSON.parse(localStorage.getItem('hapanel_settings')).rooms.map(({ name }) => name), ['Bod', 'Bad', 'Stue'], 'the order is saved')
})

// Gives the rows of a settings list 100 px tall boxes, one under the other, and drags the handle of one of them.
function rowsOf(page, rowSelector) {
  const rows = $$(page, rowSelector)
  rows.forEach((row, index) => layout(row, { top: index * 100, height: 100 }))
  layout($(page, '.loc-list'), { top: 0, height: rows.length * 100 })
  return rows
}

function drag(handle, from, to, { release = 'pointerup' } = {}) {
  const pointer = (type, clientY) => handle.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, button: 0, pointerId: 1, clientY }))
  pointer('pointerdown', from)
  pointer('pointermove', (from + to) / 2)
  pointer('pointermove', to)
  pointer(release, to)
}

test('hidden devices are edited under Rooms and saved when the field is left', async (t) => {
  t.after(async () => {
    store.setExcludedEntities(['browser_mod_*'])
    store.disconnect() // clears the entities and the time of the last device update
    await settle()
  })
  store.updateEntity('light.stue', { entity_id: 'light.stue', state: 'on' })
  store.updateEntity('light.browser_mod_x', { entity_id: 'light.browser_mod_x', state: 'on' })
  const page = settingsPage(t, 'rooms')
  const field = $(page, '#excluded-entities')
  assert.equal(field.value, 'browser_mod_*')
  assert.equal(text($(page, '.excluded-count')), tr('settings.excluded_count', { count: 1 }))
  assert.equal($(page, 'label[for="excluded-entities"]').textContent.trim(), tr('settings.excluded_hint'), 'the field has a label')

  setValue(field, 'browser_mod_*\n Light.Stue \n')
  assert.equal(page._canAutoReturn(), false, 'typing blocks auto-return')
  assert.deepEqual(store.excludedEntities, ['browser_mod_*'], 'nothing is saved while typing')
  setValue(field, field.value, 'change')
  assert.deepEqual(store.excludedEntities, ['browser_mod_*', 'light.stue'])
  assert.equal(field.value, 'browser_mod_*\nlight.stue', 'the list is shown cleaned up')
  assert.equal(store.toast, tr('settings.excluded_saved'))
  assert.equal(page._canAutoReturn(), true)
  assert.equal(text($(page, '.excluded-count')), tr('settings.excluded_count', { count: 2 }))
  assert.deepEqual(store.getEntitiesByDomain('light'), [])
})

test('rooms can be dragged to a new place by their handle', async (t) => {
  keepPlacesAndRooms(t)
  store.applySettings({ rooms: [{ name: 'Stue', entityIds: { 'light.stue': {} } }, { name: 'Bad', entityIds: {} }, { name: 'Bod', entityIds: {} }, { name: 'Kontor', entityIds: {} }] })
  const page = settingsPage(t, 'rooms')
  const order = () => store.rooms.map(({ name }) => name)
  let rows = rowsOf(page, '.room-item')
  const handle = $(rows[0], '.drag-handle')
  assert.equal(handle.getAttribute('aria-hidden'), 'true', 'the arrows remain the way for keyboards and screen readers')

  const pointer = (type, clientY) => handle.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, button: 0, pointerId: 1, clientY }))
  pointer('pointerdown', 50)
  pointer('pointermove', 260)
  assert.ok($(page, '.loc-list').classList.contains('sorting'))
  assert.ok(rows[0].classList.contains('dragging'))
  assert.equal(rows[0].style.transform, 'translateY(210px)', 'the row follows the finger')
  assert.deepEqual(rows.slice(1).map((row) => row.style.transform), ['translateY(-100px)', 'translateY(-100px)', ''], 'the rows it passes slide up')
  pointer('pointerup', 260)
  assert.deepEqual(order(), ['Bad', 'Bod', 'Stue', 'Kontor'])
  assert.deepEqual($$(page, '.room-item .loc-list-name').map(text), ['Bad', 'Bod', 'Stue', 'Kontor'])
  assert.deepEqual(store.rooms[2].entityIds, { 'light.stue': {} }, 'the devices move with the room')
  assert.deepEqual(JSON.parse(localStorage.getItem('hapanel_settings')).rooms.map(({ name }) => name), order(), 'the order is saved')

  rows = rowsOf(page, '.room-item')
  drag($(rows[3], '.drag-handle'), 350, -500)
  assert.deepEqual(order(), ['Kontor', 'Bad', 'Bod', 'Stue'], 'dragging past the top puts the room first')

  rows = rowsOf(page, '.room-item')
  drag($(rows[0], '.drag-handle'), 50, 260, { release: 'pointercancel' })
  assert.deepEqual(order(), ['Kontor', 'Bad', 'Bod', 'Stue'], 'a cancelled drag changes nothing')
  assert.equal(rows[0].style.transform, '', 'and puts the rows back')
  assert.ok(!$(page, '.loc-list').classList.contains('sorting'))

  drag($(rows[1], '.drag-handle'), 150, 160)
  assert.deepEqual(order(), ['Kontor', 'Bad', 'Bod', 'Stue'], 'a small move keeps the room where it was')
})

test('places can be dragged, but never above the home place', async (t) => {
  keepPlacesAndRooms(t)
  store.applySettings({ weatherLocations: [{ name: 'Oslo', lat: 59.91, lon: 10.75, isHome: true }, { name: 'Bergen', lat: 60.39, lon: 5.32 }, { name: 'Tromsø', lat: 69.65, lon: 18.96 }] })
  const page = settingsPage(t, 'weather')
  const names = () => store.weatherLocations.map(({ name }) => name)
  let rows = rowsOf(page, '.loc-list-item')
  assert.equal($(rows[0], '.drag-handle'), null, 'the home place cannot be dragged')
  assert.ok($(rows[0], '.drag-handle-space'), 'but keeps the space, so the names line up')

  store.activeWeatherIndex = 1
  drag($(rows[2], '.drag-handle'), 250, -400)
  assert.deepEqual(names(), ['Oslo', 'Tromsø', 'Bergen'], 'the place stops just below the home place')
  assert.equal(store.activeWeatherLocation.name, 'Bergen', 'the place shown on the weather page stays shown')

  rows = rowsOf(page, '.loc-list-item')
  drag($(rows[1], '.drag-handle'), 150, 900)
  assert.deepEqual(names(), ['Oslo', 'Bergen', 'Tromsø'])
  assert.deepEqual(JSON.parse(localStorage.getItem('hapanel_settings')).weatherLocations.map(({ name }) => name), names(), 'the order is saved')
  store.moveWeatherLocationTo(2, 0)
  assert.deepEqual(names(), ['Oslo', 'Bergen', 'Tromsø'], 'the store keeps the home place first as well')
})

test('the connection section shows the server and status and can disconnect', async (t) => {
  const page = settingsPage(t, 'connection')
  assert.equal(text($(page, '.conn-status')), tr('settings.offline'))
  assert.ok($(page, '.conn-status').classList.contains('offline'))
  assert.equal(text($(page, '.conn-last')), tr('settings.never'))
  assert.equal($(page, '#ha-browser-login').hidden, false, 'browser login is offered while not connected')

  connectedHa(t)
  t.after(async () => { store.disconnect(); await settle() })
  await store.connect('https://ha.example:8123', 'token')
  await settle()
  assert.equal(text($(page, '.conn-server')), 'https://ha.example:8123')
  assert.equal(text($(page, '.conn-status')), tr('settings.online'))
  assert.notEqual(text($(page, '.conn-last')), tr('settings.never'))
  assert.equal($(page, '#ha-browser-login').hidden, true, 'and hidden once connected')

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
  assert.equal($(fresh, '#update-msg').textContent, `${tr('update.latest', { version: '1.0.2' })} ${tr('update.running_other', { running: 'dev', installed: '1.0.2' })}`,
    'an older copy in this page is pointed out')
  assert.ok(!$(fresh, '#update-msg').classList.contains('ok'))
  globalThis.__APP_RELEASE__ = '1.0.2'
  t.after(() => { delete globalThis.__APP_RELEASE__ })
  click($(fresh, '#update-check-btn'))
  await settle()
  assert.equal($(fresh, '#update-msg').textContent, tr('update.latest', { version: '1.0.2' }), 'the same version needs no note')
  assert.equal($(fresh, '#update-install-btn').hidden, true)
  click($(fresh, '#refresh-btn'))
  assert.equal(manualReloads, 1, 'Reload panel reloads at once')
  assert.equal(text($(fresh, '#refresh-btn')), tr('settings.reload'))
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
