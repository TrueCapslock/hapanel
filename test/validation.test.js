import assert from 'node:assert/strict'
import { test } from 'node:test'
import { getSavedUrl, normalizeServerUrl, saveUrl } from '../src/api/auth.js'
import { escapeHtml } from '../src/html.js'
import { defaultWallPanel, validateSettings } from '../src/settings-data.js'
import { memoryStorage } from './support/browser-env.js'

function useStorage(t, initial) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous)
    else delete globalThis.localStorage
  })
  globalThis.localStorage = memoryStorage(initial)
  return globalThis.localStorage
}

test('server addresses are trimmed and must be plain http(s)', () => {
  assert.equal(normalizeServerUrl('  https://ha.example:8123/  '), 'https://ha.example:8123')
  assert.equal(normalizeServerUrl('http://ha.example/subpath///'), 'http://ha.example/subpath')
  for (const value of ['ws://ha.example', 'https://a:b@ha.example', 'https://ha.example?x=1', 'https://ha.example#top']) {
    assert.throws(() => normalizeServerUrl(value), /valid Home Assistant server URL/, value)
  }
  assert.throws(() => normalizeServerUrl('ha.example'))
})

test('saving an address keeps only origin and path of http(s) URLs', (t) => {
  const storage = useStorage(t)
  saveUrl('https://ha.example:8123/panel/?token=secret#x')
  assert.equal(storage.getItem('hapanel:connectionUrl'), 'https://ha.example:8123/panel/')
  saveUrl('https://user:pw@other.example')
  saveUrl('javascript:alert(1)')
  saveUrl('not a url')
  assert.equal(storage.getItem('hapanel:connectionUrl'), 'https://ha.example:8123/panel/')
})

test('legacy saved connections migrate the address and drop stored tokens', (t) => {
  const storage = useStorage(t, {
    'hapanel:connection': '{broken json',
    hapanel_connection: JSON.stringify({ serverUrl: 'http://legacy.local:8123/', token: 'old-token' }),
    ha_token: 'old-token',
    token: 'old-token',
  })
  assert.equal(getSavedUrl(), 'http://legacy.local:8123/')
  assert.deepEqual(storage.keys(), ['hapanel:connectionUrl'])

  useStorage(t, { ha_url: 'https://plain.example' })
  assert.equal(getSavedUrl(), 'https://plain.example/')

  useStorage(t, {})
  assert.equal(getSavedUrl(), '')
})

test('unavailable browser storage does not break saving or loading the address', (t) => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous)
    else delete globalThis.localStorage
  })
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw new Error('SecurityError') } })
  assert.equal(getSavedUrl(), '')
  assert.doesNotThrow(() => saveUrl('https://ha.example'))
})

test('HTML escaping covers all special characters and empty values', () => {
  assert.equal(escapeHtml(`<a href="x" title='y'>&</a>`), '&lt;a href=&quot;x&quot; title=&#39;y&#39;&gt;&amp;&lt;/a&gt;')
  assert.equal(escapeHtml(null), '')
  assert.equal(escapeHtml(undefined), '')
  assert.equal(escapeHtml(42), '42')
})

test('settings validation rejects malformed values field by field', () => {
  assert.deepEqual(validateSettings({}), {})
  for (const data of [null, [], 'settings']) assert.throws(() => validateSettings(data), /Invalid settings/)
  assert.throws(() => validateSettings({ language: 'svensk' }), /Invalid language/)
  assert.throws(() => validateSettings({ units: 'nautical' }), /Invalid units/)

  assert.deepEqual(validateSettings({ wallPanel: {} }).wallPanel, defaultWallPanel)
  for (const wallPanel of [
    null, [], { nightDimming: 'yes' }, { nightStart: '7:00' }, { nightEnd: '24:00' }, { nightStart: 2200 },
    { homeAfter: 1.5 }, { homeAfter: -1 }, { homeAfter: 181 },
  ]) {
    assert.throws(() => validateSettings({ wallPanel }), /Invalid wall panel settings/, JSON.stringify(wallPanel))
  }
  assert.deepEqual(validateSettings({ wallPanel: { homeAfter: 180, extra: true } }).wallPanel,
    { ...defaultWallPanel, homeAfter: 180 })

  assert.throws(() => validateSettings({ weatherLocations: {} }), /Invalid weather locations/)
  for (const place of [null, { name: 1, lat: 0, lon: 0 }, { name: 'X', lat: 91, lon: 0 }, { name: 'X', lat: 0, lon: -181 }, { name: 'X', lat: '1', lon: 0 }]) {
    assert.throws(() => validateSettings({ weatherLocations: [place] }), /Invalid weather location/, JSON.stringify(place))
  }
  assert.deepEqual(validateSettings({ weatherLocations: [{ name: 'Oslo', lat: 59.9, lon: 10.7, isHome: 'yes', extra: 1 }] }).weatherLocations,
    [{ name: 'Oslo', lat: 59.9, lon: 10.7, isHome: false }])

  assert.throws(() => validateSettings({ rooms: {} }), /Invalid rooms/)
  assert.throws(() => validateSettings({ rooms: [{ entityIds: {} }] }), /Invalid room/)
  assert.throws(() => validateSettings({ rooms: [{ name: 'Stue', entityIds: 'light.stue' }] }), /Invalid room entities/)
  for (const entityIds of [{ 'Light.Stue': {} }, { stue: {} }, { 'light.stue': 'x' }, ['light.stue', 7]]) {
    assert.throws(() => validateSettings({ rooms: [{ name: 'Stue', entityIds }] }), /Invalid room entity/, JSON.stringify(entityIds))
  }
  assert.throws(() => validateSettings({ rooms: [{ name: 'Stue', entityIds: { 'light.stue': { x: 101 } } }] }), /Invalid plan coordinates/)
  assert.deepEqual(validateSettings({ rooms: [{ name: 'Stue' }, { name: 'Bad', entityIds: { 'light.bad': { y: 0 } } }] }).rooms,
    [{ name: 'Stue', entityIds: {} }, { name: 'Bad', entityIds: { 'light.bad': { y: 0 } } }])
})

test('weather places keep one home place, and it comes first', () => {
  const places = (list) => validateSettings({ weatherLocations: list }).weatherLocations.map(({ name, isHome }) => `${name}${isHome ? '*' : ''}`)
  const place = (name, isHome) => ({ name, lat: 60, lon: 10, isHome })
  assert.deepEqual(places([place('Bergen'), place('Oslo', true), place('Tromsø', true)]), ['Oslo*', 'Bergen', 'Tromsø'],
    'the first home place wins and moves to the top')
  assert.deepEqual(places([place('Bergen'), place('Oslo')]), ['Bergen', 'Oslo'], 'without a home place the order is kept')
  assert.deepEqual(places([]), [])
})

test('the indoor sensor is a sensor or thermostat id, or none', () => {
  assert.equal(validateSettings({ indoorSensor: 'sensor.stue_temp' }).indoorSensor, 'sensor.stue_temp')
  assert.equal(validateSettings({ indoorSensor: 'climate.stue' }).indoorSensor, 'climate.stue')
  assert.equal(validateSettings({ indoorSensor: null }).indoorSensor, null)
  for (const bad of ['light.stue', 'sensor.Stue', '', 7]) {
    assert.throws(() => validateSettings({ indoorSensor: bad }), /Invalid indoor sensor/)
  }
  const { rooms } = validateSettings({ rooms: [{ name: 'Stue', entityIds: { 'light.a': { hidden: true, x: 5 }, 'light.b': { hidden: 'yes' } } }] })
  assert.deepEqual(rooms[0].entityIds, { 'light.a': { x: 5, hidden: true }, 'light.b': {} }, 'only a true hidden mark is kept')
})

test('hidden device patterns are cleaned up and match the whole id or the part after the dot', async () => {
  const { excludeMatcher, parseExcluded } = await import('../src/settings-data.js')
  assert.deepEqual(parseExcluded(' browser_mod_* \n\nLight.Kjeller, light.kjeller\n'), ['browser_mod_*', 'light.kjeller'], 'trimmed, lower case, no blanks or duplicates')
  assert.deepEqual(validateSettings({ excludedEntities: ['A', ' a ', ''] }).excludedEntities, ['a'])
  assert.throws(() => validateSettings({ excludedEntities: 'browser_mod_*' }), /Invalid excluded entities/)
  assert.throws(() => validateSettings({ excludedEntities: [7] }), /Invalid excluded entity/)

  const hidden = excludeMatcher(['browser_mod_*', 'light.kjeller', 'sensor.*_battery'])
  assert.equal(hidden('light.browser_mod_abc123'), true, 'browser_mod_* matches after the dot')
  assert.equal(hidden('media_player.browser_mod_kjokken'), true)
  assert.equal(hidden('light.kjeller'), true)
  assert.equal(hidden('light.kjeller_2'), false, 'without * the whole id must match')
  assert.equal(hidden('sensor.dor_battery'), true)
  assert.equal(hidden('light.stue_browser_mod'), false)
  assert.equal(hidden('LIGHT.KJELLER'), true, 'case is ignored')
  assert.equal(excludeMatcher(['light.(x)+'])('light.(x)+'), true, 'other characters are matched literally')
  assert.equal(excludeMatcher([])('light.browser_mod_x'), false)
})
