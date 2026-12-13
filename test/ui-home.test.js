import assert from 'node:assert/strict'
import { test } from 'node:test'
import { installDom, settle, mount, click, setValue, $, $$ } from './support/dom-env.js'
import { installFakeWebSocket } from './support/fake-websocket.js'

installDom()

const { store } = await import('../src/store.js')
const { HomePage } = await import('../src/components/home-page.js')
const { SettingsPage } = await import('../src/components/settings-page.js')
const { t: tr } = await import('../src/i18n.js')

const entity = (entity_id, state, attributes = {}) => ({ entity_id, state, attributes })
const values = (page) => $$(page, '.home-menu-value').map((el) => el.hidden ? '' : el.textContent.replace(/\s+/g, ' ').trim())
const details = (page) => $$(page, '.home-menu-card small').map((el) => el.textContent)

async function connect(t, entities) {
  const before = { weatherLocations: [], rooms: store.rooms, indoorSensor: store.indoorSensor }
  store.applySettings({ weatherLocations: [], indoorSensor: null })
  const ws = installFakeWebSocket({ get_states: entities })
  t.after(async () => { store.disconnect(); ws.restore(); store.applySettings(before); await settle() })
  await store.connect('https://ha.example:8123', 'token')
  await settle()
}

function openHome(t) {
  const page = mount(HomePage())
  t.after(() => page._cleanup())
  return page
}

test('the home cards show the outdoor temperature, how many lights are on and off, and the indoor temperature', async (t) => {
  await connect(t, [
    entity('weather.home', 'cloudy', { temperature: 4.5, temperature_unit: '°C', friendly_name: 'Forecast' }),
    entity('light.a', 'on'), entity('light.b', 'on'), entity('light.c', 'off'), entity('light.d', 'off'), entity('light.e', 'off'),
    entity('climate.stue', 'heat', { current_temperature: 21.5, friendly_name: 'Stue' }),
    entity('sensor.bad', '24.2', { device_class: 'temperature', unit_of_measurement: '°C', friendly_name: 'Bad' }),
  ])
  store.setRooms([{ name: 'Stue', entityIds: { 'light.e': { hidden: true } } }])
  await settle()
  const page = openHome(t)
  assert.deepEqual(values(page), ['4.5°', `2 ${tr('home.lights_suffix', { on: 2, total: 4 })}`, '21.5°'],
    'a light removed from the floor plan is not counted; the first thermostat is used by default')
  assert.deepEqual(details(page), [tr('menu.weather_detail'), tr('menu.lighting_detail'), tr('menu.hvac_detail')], 'no source names on the cards')

  store.setIndoorSensor('sensor.bad')
  await settle()
  assert.equal(values(page)[2], '24.2°', 'the chosen sensor is shown')
})

test('the home place forecast is used on the weather card, and cards without data keep their text', async (t) => {
  await connect(t, [])
  const page = openHome(t)
  assert.deepEqual(values(page), ['', '', ''], 'the demo thermostat is not shown as the indoor temperature')
  assert.deepEqual(details(page), [tr('menu.weather_detail'), tr('menu.lighting_detail'), tr('menu.hvac_detail')])

  store.applySettings({ weatherLocations: [{ name: 'Oslo', lat: 59.91, lon: 10.75, isHome: true }] })
  await settle(8) // let the forecast request finish first, so it does not overwrite the one set here
  store.weatherLocations[0].weather = { temperature: -3.2 }
  store.weatherLocations[0].loading = false
  store.setIndoorSensor(null)
  await settle()
  assert.equal(values(page)[0], '-3.2°')
})

test('the indoor sensor is chosen under Settings › General', async (t) => {
  await connect(t, [
    entity('climate.stue', 'heat', { current_temperature: 21.5, friendly_name: 'Stue' }),
    entity('sensor.bad', '24.2', { device_class: 'temperature', unit_of_measurement: '°C', friendly_name: 'Bad' }),
    entity('sensor.fukt', '40', { device_class: 'humidity', friendly_name: 'Fukt' }),
  ])
  const page = mount(SettingsPage())
  t.after(() => page._cleanup())
  click($(page, '[data-section="general"]'))
  const select = () => $(page, '#indoor-sensor')
  assert.deepEqual([...select().options].map((o) => o.textContent), [tr('settings.indoor_auto'), 'Stue', 'Bad'], 'only temperatures are offered')
  setValue(select(), 'sensor.bad', 'change')
  await settle()
  assert.equal(store.indoorSensor, 'sensor.bad')
  assert.equal(JSON.parse(localStorage.getItem('hapanel_settings')).indoorSensor, 'sensor.bad', 'the choice is saved')
  assert.equal(select().value, 'sensor.bad')
})
