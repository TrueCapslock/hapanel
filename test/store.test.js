import assert from 'node:assert/strict'
import { test } from 'node:test'
import { installBrowserEnv, flush } from './support/browser-env.js'
import { installFakeWebSocket } from './support/fake-websocket.js'

// Settings saved by an earlier session, plus weather places in the legacy storage key.
installBrowserEnv({
  hapanel_settings: JSON.stringify({
    language: 'norwegian',
    units: 'metric',
    rooms: [{ name: 'Stue', entityIds: { 'light.stue': { x: 10, y: 20 } } }],
    wallPanel: { nightDimming: true, nightStart: '23:00', nightEnd: '06:30', homeAfter: 5 },
  }),
  hapanel_weather_locations: JSON.stringify([{ name: 'Oslo', lat: 59.91, lon: 10.75, isHome: true }]),
})

const yrRequests = []
globalThis.fetch = async (url) => {
  yrRequests.push(String(url))
  return new Response(JSON.stringify({
    properties: { timeseries: [{ time: '2026-12-14T09:00:00Z', data: { instant: { details: { air_temperature: 3 } } } }] },
  }))
}

const { store, onChange } = await import('../src/store.js')
const { t: tr } = await import('../src/i18n.js')
const failsWith = (key) => (error) => error.message === tr(key)
const savedSettings = () => JSON.parse(localStorage.getItem('hapanel_settings'))

test('saved settings and legacy weather places are loaded at start-up', () => {
  assert.equal(store.language, 'norwegian')
  assert.equal(globalThis.__language__, 'norwegian')
  assert.equal(store.units, 'metric')
  assert.deepEqual(store.rooms, [{ name: 'Stue', entityIds: { 'light.stue': { x: 10, y: 20 } } }])
  assert.deepEqual(store.wallPanel, { nightDimming: true, nightStart: '23:00', nightEnd: '06:30', homeAfter: 5 })
  assert.deepEqual(store.weatherLocations.map(({ name, lat, lon, isHome }) => ({ name, lat, lon, isHome })),
    [{ name: 'Oslo', lat: 59.91, lon: 10.75, isHome: true }])
  assert.equal(yrRequests.length, 1, 'the saved place is fetched at start-up')
  assert.equal(store.currentView, 'home')
  assert.equal(store.connected, false)
})

test('changes are batched into one notification per frame', async () => {
  let calls = 0
  const stop = onChange(() => { calls++ })
  store.navigate('lights')
  store.selectClimate('climate.stue')
  store.toggleSidebar()
  assert.equal(calls, 0, 'listeners run on the next frame')
  await flush()
  assert.equal(calls, 1)
  assert.equal(store.currentView, 'lights')
  assert.equal(store.selectedClimateId, 'climate.stue')
  assert.equal(store.sidebarOpen, true)

  store.navigate('home')
  assert.equal(store.sidebarOpen, false, 'navigating closes the sidebar')
  store.setView('settings')
  store.closeSidebar()
  stop()
  await flush()
  assert.equal(calls, 1, 'unsubscribed listeners are not called')
  assert.equal(store.currentView, 'settings')
  store.navigate('home')
  await flush()
})

test('the connection dialog and toasts update the state', async (t) => {
  store.openConnectionDialog()
  assert.equal(store.showConnectionDialog, true)
  assert.equal(store.error, null)
  store.closeConnectionDialog()
  assert.equal(store.showConnectionDialog, false)
  store.connectionUrl = 'http://ha.local:8123'
  assert.equal(store.connectionUrl, 'http://ha.local:8123')

  t.mock.timers.enable({ apis: ['setTimeout'] })
  store.showToast('Lagret')
  assert.equal(store.toast, 'Lagret')
  t.mock.timers.tick(3999)
  assert.equal(store.toast, 'Lagret')
  store.showToast('Igjen', 1000)
  t.mock.timers.tick(1000)
  assert.equal(store.toast, null)
  await flush()
})

test('entity updates add, replace and remove entities and record the time', async () => {
  const before = Date.now()
  store.updateEntity('light.stue', { entity_id: 'light.stue', state: 'on' })
  store.updateEntity('light.gang', { entity_id: 'light.gang', state: 'off' })
  store.updateEntity('light.stue', { entity_id: 'light.stue', state: 'off' })
  assert.deepEqual(store.entities.map(({ entity_id, state }) => [entity_id, state]), [['light.stue', 'off'], ['light.gang', 'off']])
  assert.ok(store.lastDeviceUpdate >= before)
  assert.equal(store.getEntity('light.gang').state, 'off')
  assert.deepEqual(store.getEntitiesByDomain('light').map(({ entity_id }) => entity_id), ['light.stue', 'light.gang'])

  store.updateEntity('light.gang', null)
  store.updateEntity('light.unknown', null)
  assert.equal(store.getEntity('light.gang'), null)
  store.updateEntity('light.stue', null)
  assert.deepEqual(store.entities, [])
  await flush()
})

test('hidden devices are left out of every list, browser_mod_ ones by default', async () => {
  assert.deepEqual(store.excludedEntities, ['browser_mod_*'], 'the default hides Browser Mod devices')
  store.updateEntity('light.stue', { entity_id: 'light.stue', state: 'on' })
  store.updateEntity('light.browser_mod_1a2b', { entity_id: 'light.browser_mod_1a2b', state: 'on' })
  store.updateEntity('sensor.browser_mod_1a2b_battery', { entity_id: 'sensor.browser_mod_1a2b_battery', state: '80' })
  assert.deepEqual(store.getEntitiesByDomain('light').map(({ entity_id }) => entity_id), ['light.stue'])
  assert.deepEqual(store.entities.map(({ entity_id }) => entity_id), ['light.stue'])
  assert.equal(store.hiddenEntityCount, 2)

  store.setExcludedEntities(['light.stue', ''])
  assert.deepEqual(store.excludedEntities, ['light.stue'])
  assert.deepEqual(store.getEntitiesByDomain('light').map(({ entity_id }) => entity_id), ['light.browser_mod_1a2b'], 'a new list applies at once')
  assert.deepEqual(savedSettings().excludedEntities, ['light.stue'], 'and is saved')
  assert.equal(JSON.parse(store.exportSettings()).excludedEntities[0], 'light.stue', 'and is part of the backup')

  store.applySettings({ excludedEntities: [] })
  assert.equal(store.getEntitiesByDomain('light').length, 2, 'an imported list applies as well')
  store.setExcludedEntities(['browser_mod_*'])
  for (const id of ['light.stue', 'light.browser_mod_1a2b', 'sensor.browser_mod_1a2b_battery']) store.updateEntity(id, null)
  await flush()
})

test('without thermostats a demo thermostat with its own schedule is offered', async () => {
  const [demo] = store.getEntitiesByDomain('climate')
  assert.equal(demo.entity_id, 'climate.dummy_thermostat')
  assert.equal(demo.isDemo, true)
  assert.equal(demo.attributes.temperature, 22)
  assert.equal(store.getEntity('climate.dummy_thermostat').isDemo, true)
  assert.equal(store.getEntity('climate.missing'), null)

  const empty = store.getSchedule(demo.entity_id)
  assert.deepEqual(empty, { points: [], revision: '[]' })
  const points = [{ day: 'mon', time: '07:00', value: 21 }]
  const saved = store.saveSchedule(demo.entity_id, points, empty.revision)
  assert.deepEqual(saved.points, points)
  assert.throws(() => store.saveSchedule(demo.entity_id, [], empty.revision), /demo schedule changed/)
  assert.throws(() => store.saveSchedule(demo.entity_id, [{ day: 'xyz', time: '7', value: 1 }], saved.revision))

  store.updateEntity('climate.stue', { entity_id: 'climate.stue', state: 'heat', attributes: {} })
  assert.deepEqual(store.getEntitiesByDomain('climate').map(({ entity_id }) => entity_id), ['climate.stue'])
  assert.throws(() => store.getSchedule('climate.stue'), /disconnected/)
  assert.throws(() => store.saveSchedule('climate.stue', [], '[]'), /disconnected/)
  assert.throws(() => store.saveSchedule('climate.gone', [], '[]'), /no longer exists/)
  store.updateEntity('climate.stue', null)
  await flush()
})

test('weather places can be added, chosen, made home and removed', async () => {
  yrRequests.length = 0
  store.addWeatherLocation(91, 10, 'Invalid')
  store.addWeatherLocation(60, 181, 'Invalid')
  store.addWeatherLocation(Number.NaN, 10, 'Invalid')
  assert.equal(store.weatherLocations.length, 1)

  store.addWeatherLocation(60.39, 5.32, 'Bergen')
  assert.equal(store.weatherLocations.length, 2)
  assert.equal(store.activeWeatherIndex, 1)
  assert.equal(store.activeWeatherLocation.name, 'Bergen')
  assert.equal(store.activeWeatherLocation.loading, true)
  await flush()
  assert.equal(store.activeWeatherLocation.loading, false)
  assert.equal(store.activeWeatherLocation.weather.temperature, 3)
  assert.match(yrRequests[0], /lat=60\.3900&lon=5\.3200/)
  assert.deepEqual(savedSettings().weatherLocations.map(({ name }) => name), ['Oslo', 'Bergen'])

  store.activeWeatherIndex = 0
  assert.equal(store.activeWeatherIndex, 0)
  store.addWeatherLocation(60.394, 5.324, 'Bergen sentrum')
  assert.equal(store.weatherLocations.length, 2, 'a place within 0.01° is reused')
  assert.equal(store.activeWeatherIndex, 1)
  store.activeWeatherIndex = 99
  assert.equal(store.activeWeatherIndex, 1)
  store.activeWeatherIndex = -5
  assert.equal(store.activeWeatherIndex, 0)
  await flush()

  store.removeWeatherLocation(0)
  assert.equal(store.weatherLocations.length, 2, 'the home place cannot be removed')
  const places = () => store.weatherLocations.map(({ name, isHome }) => `${name}${isHome ? '*' : ''}`)
  store.setHomeLocation(1)
  assert.deepEqual(places(), ['Bergen*', 'Oslo'], 'the new home place is the only one, and it moves to the top')
  assert.equal(store.activeWeatherLocation.name, 'Oslo', 'the place shown stays shown')
  store.setHomeLocation(0)
  store.setHomeLocation(7)
  store.moveWeatherLocation(1, -1)
  assert.deepEqual(places(), ['Bergen*', 'Oslo'], 'nothing moves above the home place')
  store.addWeatherLocation(63.43, 10.39, 'Home Assistant', true, true)
  assert.deepEqual(places(), ['Bergen*', 'Oslo'], 'Home Assistant\'s position does not add a second home place')
  assert.equal(store.activeWeatherLocation.name, 'Oslo')
  store.addWeatherLocation(59.91, 10.75, 'Home Assistant', true, true)
  assert.deepEqual(places(), ['Bergen*', 'Oslo'], 'nor does it take over the chosen home place when it is already a place')
  store.activeWeatherIndex = 0
  store.removeWeatherLocation(1)
  assert.deepEqual(store.weatherLocations.map(({ name }) => name), ['Bergen'])
  assert.equal(store.activeWeatherIndex, 0)
  store.removeWeatherLocation(0)
  assert.equal(store.weatherLocations.length, 1, 'the last place is kept')
  await flush()
})

test('weather errors are kept per place and refreshing skips places that are loading', async () => {
  const original = globalThis.fetch
  globalThis.fetch = async () => new Response('{}', { status: 503 })
  store.refreshYrWeather()
  await flush()
  assert.equal(store.activeWeatherLocation.error, 'Yr.no API error 503')
  assert.equal(store.activeWeatherLocation.loading, false)
  globalThis.fetch = original

  yrRequests.length = 0
  store.refreshActiveWeather()
  store.refreshActiveWeather()
  assert.equal(yrRequests.length, 1)
  await flush()
  assert.equal(store.activeWeatherLocation.error, null)
})

test('wall panel and room settings are validated and saved', async () => {
  assert.throws(() => store.setWallPanel({ nightStart: '25:00' }), /Invalid wall panel settings/)
  assert.equal(store.wallPanel.nightStart, '23:00')
  store.setWallPanel({ nightDimming: false, nightStart: '21:30', nightEnd: '07:00', homeAfter: 0 })
  assert.deepEqual(savedSettings().wallPanel, { nightDimming: false, nightStart: '21:30', nightEnd: '07:00', homeAfter: 0 })

  store.setRooms([{ name: 'Kjøkken', entityIds: {} }])
  assert.deepEqual(savedSettings().rooms, [{ name: 'Kjøkken', entityIds: {} }])
  store.language = 'english'
  assert.equal(globalThis.__language__, 'english')
  store.units = 'imperial'
  assert.equal(savedSettings().units, 'imperial')
  await flush()
})

test('settings round-trip through export and import, and invalid imports change nothing', async () => {
  const exported = JSON.parse(store.exportSettings())
  assert.deepEqual(Object.keys(exported).sort(), ['excludedEntities', 'indoorSensor', 'language', 'rooms', 'units', 'wallPanel', 'weatherLocations'])
  assert.deepEqual(Object.keys(exported.weatherLocations[0]).sort(), ['isHome', 'lat', 'lon', 'name'])

  assert.equal(store.importSettings('{not json'), false)
  assert.equal(store.importSettings(JSON.stringify({ language: 'klingon' })), false)
  assert.equal(store.language, 'english')

  localStorage.setItem('hapanel_weather_locations', '[]')
  assert.equal(store.importSettings(JSON.stringify({
    ...exported,
    language: 'norwegian',
    weatherLocations: [
      { name: 'Tromsø', lat: 69.65, lon: 18.96, isHome: true },
      { name: 'Bodø', lat: 67.28, lon: 14.4 },
    ],
  })), true)
  assert.equal(store.language, 'norwegian')
  assert.equal(globalThis.__language__, 'norwegian')
  assert.equal(localStorage.getItem('hapanel_weather_locations'), null)
  assert.deepEqual(store.weatherLocations.map(({ name }) => name), ['Tromsø', 'Bodø'])
  await flush()
  assert.ok(store.weatherLocations.every((place) => place.weather), 'imported places are fetched')

  store.applySettings({ weatherLocations: [{ name: 'Tromsø', lat: 69.65, lon: 18.96, isHome: true }] })
  assert.equal(store.activeWeatherIndex, 0)
  await flush()
})

test('server import and export need a connection', async () => {
  await assert.rejects(store.exportToServer(), failsWith('settings.not_connected'))
  await assert.rejects(store.importFromServer(), failsWith('settings.not_connected'))
})

test('connecting loads configuration, areas and the home forecast, and disconnect clears it', async (t) => {
  const ws = installFakeWebSocket({
    get_states: [{ entity_id: 'light.stue', state: 'on' }],
    get_config: { time_zone: 'Europe/Oslo', latitude: 63.43, longitude: 10.39, unit_system: { temperature: '°F' } },
    'config/area_registry/list': [{ area_id: 'stue', name: 'Stue' }, { area_id: 'bad', name: 'Bad' }],
    'config/entity_registry/list': [
      { entity_id: 'light.stue', area_id: 'stue' },
      { entity_id: 'light.bad', area_id: 'bad' },
      { entity_id: 'light.ute', area_id: 'garden' },
      { entity_id: 'sensor.none', area_id: null },
    ],
    'frontend/get_user_data': { value: { language: 'english' } },
  })
  t.after(() => { store.disconnect(); ws.restore() })
  store.applySettings({ weatherLocations: [{ name: 'Bergen', lat: 60.39, lon: 5.32 }] })

  await store.connect('https://ha.example:8123/', 'token')
  assert.equal(store.connected, true)
  assert.equal(store.connecting, false)
  assert.equal(store.online, true)
  assert.equal(store.timeZone, 'Europe/Oslo')
  assert.equal(store.latitude, 63.43)
  assert.equal(store.temperatureUnit, '°F')
  assert.equal(store.getEntitiesByDomain('climate')[0].attributes.temperature, 72, 'demo thermostat follows °F')
  assert.equal(localStorage.getItem('hapanel:connectionUrl'), 'https://ha.example:8123/')
  assert.deepEqual(store.entities.map(({ entity_id }) => entity_id), ['light.stue'])
  assert.deepEqual(store.weatherLocations.map(({ lat, isHome }) => [lat, isHome]), [[63.43, true], [60.39, false]],
    'without a home place, Home Assistant\'s position becomes the home place at the top')

  await flush()
  assert.deepEqual(store.entityAreaMap, { 'light.stue': 'Stue', 'light.bad': 'Bad', 'light.ute': 'garden' })
  assert.equal(store.getEntityArea('light.bad'), 'Bad')
  assert.equal(store.getEntityArea('sensor.none'), null)

  ws.last.receive({ type: 'event', event: { event_type: 'state_changed', data: { entity_id: 'light.stue', new_state: { entity_id: 'light.stue', state: 'off' } } } })
  assert.equal(store.getEntity('light.stue').state, 'off')

  await store.exportToServer()
  assert.equal(ws.last.sent.at(-1).type, 'frontend/set_user_data')
  assert.equal(ws.last.sent.at(-1).value.language, store.language)
  await store.importFromServer()
  assert.equal(store.language, 'english')
  ws.handlers['frontend/get_user_data'] = { value: null }
  await assert.rejects(store.importFromServer(), failsWith('settings.no_server_settings'))

  ws.last.close()
  assert.equal(store.online, false)
  assert.equal(store.connected, true, 'the panel stays on its page while reconnecting')

  store.disconnect()
  assert.equal(store.connected, false)
  assert.deepEqual(store.entities, [])
  assert.equal(store.entityAreaMap, null)
  assert.equal(store.timeZone, undefined)
  assert.equal(store.lastDeviceUpdate, null)
  await flush()
})

test('a failed connection reports the error and a second connect waits for the first', async (t) => {
  const ws = installFakeWebSocket({ auth: 'auth_invalid' })
  t.after(() => ws.restore())
  const first = store.connect('https://ha.example:8123', 'bad-token')
  const second = store.connect('https://other.example', 'x')
  assert.equal(store.connecting, true)
  await Promise.all([first, second])
  assert.equal(ws.sockets.length, 1, 'the second attempt was ignored')
  assert.equal(store.connected, false)
  assert.equal(store.connecting, false)
  assert.equal(store.error, 'Invalid Home Assistant token')
  assert.deepEqual(store.entities, [])

  await store.connect('ftp://ha.example', 'x')
  assert.match(store.error, /valid Home Assistant server URL/)
  await flush()
})

test('commands go to the demo thermostat locally and report offline or failed calls', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  await store.callService('climate', 'set_temperature', { temperature: 19.5 }, 'climate.dummy_thermostat')
  await store.callService('climate', 'set_hvac_mode', { hvac_mode: 'off' }, 'climate.dummy_thermostat')
  const [demo] = store.getEntitiesByDomain('climate')
  assert.equal(demo.attributes.temperature, 19.5)
  assert.equal(demo.state, 'off')

  globalThis.__language__ = 'english'
  await store.callService('light', 'turn_on', {}, 'light.stue')
  assert.equal(store.toast, 'Home Assistant is disconnected. The command was not sent.')
  t.mock.timers.tick(5000)
  assert.equal(store.toast, null)
  globalThis.__language__ = store.language
  await flush()
})

test('toggling sends turn_on or turn_off and failures become a toast', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const calls = []
  const ws = installFakeWebSocket({
    call_service: (message) => {
      calls.push([message.domain, message.service, message.target.entity_id])
      if (message.target.entity_id === 'switch.broken') throw new Error('Entity is unavailable')
    },
    get_states: [
      { entity_id: 'light.stue', state: 'on' },
      { entity_id: 'switch.vifte', state: 'off' },
      { entity_id: 'switch.broken', state: 'off' },
    ],
  })
  t.after(() => { store.disconnect(); ws.restore() })
  await store.connect('https://ha.example:8123', 'token')
  globalThis.__language__ = 'english'
  t.after(() => { globalThis.__language__ = store.language })

  store.toggleEntity('light.stue')
  store.toggleEntity('switch.vifte')
  store.toggleEntity('light.missing')
  await flush()
  assert.deepEqual(calls, [['light', 'turn_off', 'light.stue'], ['switch', 'turn_on', 'switch.vifte']])

  store.toggleEntity('switch.broken')
  await flush()
  assert.match(store.toast, /Entity is unavailable/)
  await flush()
})