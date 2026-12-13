import assert from 'node:assert/strict'
import { test } from 'node:test'
import { installBrowserEnv, flush } from './support/browser-env.js'

installBrowserEnv()
const { locales, t, tArray, locale } = await import('../src/i18n.js')
const { store } = await import('../src/store.js')
const units = await import('../src/units.js')

function flatten(object, prefix = '') {
  return Object.entries(object).flatMap(([key, value]) => {
    const path = prefix ? prefix + '.' + key : key
    return value && typeof value === 'object' && !Array.isArray(value) ? flatten(value, path) : [[path, value]]
  })
}

const placeholders = (value) => [...String(value).matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort()

test('English and Norwegian define the same keys with the same placeholders', () => {
  const english = new Map(flatten(locales.english))
  const norwegian = new Map(flatten(locales.norwegian))
  assert.deepEqual([...english.keys()].filter((key) => !norwegian.has(key)), [], 'missing in Norwegian')
  assert.deepEqual([...norwegian.keys()].filter((key) => !english.has(key)), [], 'missing in English')
  for (const [key, value] of english) {
    const other = norwegian.get(key)
    if (Array.isArray(value)) {
      assert.equal(other.length, value.length, key + ' has a different number of items')
    } else {
      assert.equal(typeof other, 'string', key + ' must be text')
      assert.deepEqual(placeholders(other), placeholders(value), key + ' uses different placeholders')
    }
  }
})

test('translations follow the selected language and fill in placeholders', (t_) => {
  t_.after(() => { globalThis.__language__ = 'english' })
  globalThis.__language__ = 'english'
  assert.equal(t('schedule.choose_device'), 'Choose device')
  assert.equal(locale(), 'en-GB')
  globalThis.__language__ = 'norwegian'
  assert.equal(t('schedule.choose_device'), 'Velg enhet')
  assert.equal(t('schedule.copied', { count: 3 }), 'La til 3 punkter fra mandag. Lagre for å ta dem i bruk.')
  assert.equal(locale(), 'nb-NO')
  assert.deepEqual(tArray('days').slice(0, 2), ['Mandag', 'Tirsdag'])
})

test('missing translations fall back to the key, an empty list or English', (t_) => {
  t_.after(() => { globalThis.__language__ = 'english' })
  assert.equal(t('schedule.does_not_exist'), 'schedule.does_not_exist')
  assert.equal(t('schedule.choose_device.deeper'), 'schedule.choose_device.deeper')
  assert.equal(t('schedule.copied', {}), 'Added  points from Monday. Save to apply.')
  assert.deepEqual(tArray('schedule.choose_device'), [])
  assert.deepEqual(tArray('nothing.here'), [])
  delete globalThis.__language__
  assert.equal(t('schedule.close'), 'Close')
  assert.equal(locale(), 'en-GB')
})

test('temperatures convert between the Home Assistant unit and the display unit', async (t_) => {
  t_.after(async () => { store.units = 'metric'; await flush() })
  store.units = 'metric'
  assert.equal(store.temperatureUnit, '°C')
  assert.equal(units.displayTemperatureUnit(), '°C')
  assert.equal(units.displayTemperature(21.04), 21)
  assert.equal(units.displayTemperature(70, '°F'), 21.1)
  assert.equal(units.displayTemperature('22.5'), 22.5)
  assert.equal(units.temperatureLabel(21), '21°C')
  assert.equal(units.nativeTemperature(21), 21)

  store.units = 'imperial'
  assert.equal(units.displayTemperatureUnit(), '°F')
  assert.equal(units.displayTemperature(21), 69.8)
  assert.equal(units.displayTemperature(70, 'F'), 70)
  assert.equal(units.temperatureLabel(0), '32°F')
  assert.ok(Math.abs(units.nativeTemperature(69.8) - 21) < 1e-9)
})

test('empty or invalid values are not shown as numbers', () => {
  for (const value of [null, undefined, '', 'warm', NaN, Infinity]) {
    assert.equal(units.displayTemperature(value), null)
    assert.equal(units.nativeTemperature(value), null)
    assert.equal(units.temperatureLabel(value), '--')
  }
  assert.equal(units.displayWind(null), null)
  assert.equal(units.displayWind('fast'), null)
  assert.equal(units.displayPrecipitation(undefined), null)
  assert.equal(units.displayPrecipitation('wet'), null)
})

test('wind and precipitation follow the selected unit system', async (t_) => {
  t_.after(async () => { store.units = 'metric'; await flush() })
  store.units = 'metric'
  assert.equal(units.displayWind(10, 'm/s'), 36)
  assert.equal(units.displayWind(10, 'mph'), 16)
  assert.equal(units.displayWind(10, 'kn'), 19)
  assert.equal(units.displayWind(10, 'ft/s'), 11)
  assert.equal(units.displayWind(10), 10)
  assert.equal(units.displayWind(10, 'unknown'), 10)
  assert.equal(units.displayPrecipitation(1.234), 1.23)
  assert.equal(units.displayPrecipitation(1, 'in'), 25.4)

  store.units = 'imperial'
  assert.equal(units.displayWind(36), 22)
  assert.equal(units.displayWind(10, 'mph'), 10)
  assert.equal(units.displayPrecipitation(25.4), 1)
  assert.equal(units.displayPrecipitation(0.5, 'in'), 0.5)
})
