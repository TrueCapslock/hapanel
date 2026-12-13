import assert from 'node:assert/strict'
import { test } from 'node:test'

globalThis.window = globalThis
const { fetchYrWeather } = await import('../src/api/yr.js')

function entry(time, temperature, { next1, next6, precipitation6, precipitation1, details = {} } = {}) {
  const data = { instant: { details: { air_temperature: temperature, ...details } } }
  if (next1 || precipitation1 != null) {
    data.next_1_hours = { summary: { symbol_code: next1 }, details: { precipitation_amount: precipitation1 } }
  }
  if (next6 || precipitation6 != null) {
    data.next_6_hours = { summary: { symbol_code: next6 }, details: { precipitation_amount: precipitation6 } }
  }
  return { time, data }
}

function mockFetch(t, body, { status = 200, headers = {} } = {}) {
  const calls = []
  const original = globalThis.fetch
  t.after(() => { globalThis.fetch = original })
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options })
    return new Response(JSON.stringify(body), { status, headers })
  }
  return calls
}

const forecast = {
  properties: {
    meta: { units: { wind_speed: 'm/s' } },
    timeseries: [
      entry('2026-12-14T09:00:00Z', 2.6, {
        next1: 'clearsky_day', precipitation1: 0.4, next6: 'fair_day', precipitation6: 1.2,
        details: { wind_speed: 5, relative_humidity: 81.6, wind_from_direction: 212.4, ultraviolet_index_clear_sky: 0.44 },
      }),
      entry('2026-12-14T15:00:00Z', -1.4, { next6: 'fair_day', precipitation6: 3.6 }),
      entry('2026-12-14T21:00:00Z', 4.5, { next6: 'heavysnow', precipitation6: 0.2 }),
      entry('2026-12-15T06:00:00Z', -3.2, { next6: 'lightrainandthunder_night', precipitation6: 0.6 }),
      entry('2026-12-15T12:00:00Z', 1.5, { next6: 'lightrainandthunder', precipitation6: 2.4 }),
      entry('2026-12-16T12:00:00Z', 0, { next6: 'unknownsymbol' }),
      { time: null, data: {} },
    ],
  },
}

test('Yr forecasts become current conditions, today’s hours and daily summaries', async (t) => {
  globalThis.__language__ = 'norwegian'
  t.after(() => { globalThis.__language__ = 'english' })
  const calls = mockFetch(t, forecast, { headers: { Expires: 'Mon, 14 Dec 2026 10:00:00 GMT' } })

  const result = await fetchYrWeather(59.913868, 10.752245)
  assert.equal(calls[0].url, 'https://api.met.no/weatherapi/locationforecast/2.0/complete?lat=59.9139&lon=10.7522')
  assert.equal(calls[0].options.cache, 'no-store')
  assert.equal(result.expires, Date.UTC(2026, 11, 14, 10))

  const weather = result.data
  assert.equal(weather.temperature, 3)
  assert.equal(weather.condition, 'sunny', 'uses the next hour before the next six hours')
  assert.equal(weather.symbol, 'clearsky_day')
  assert.equal(weather.wind_speed, 18, '5 m/s is 18 km/h')
  assert.equal(weather.humidity, 82)
  assert.equal(weather.wind_bearing, 212)
  assert.equal(weather.uv_index, 0.4)
  assert.equal(weather.precipitation, 0)
  assert.deepEqual(weather.todayHourly.map(({ temp }) => temp), [3, -1, 5])

  assert.deepEqual(weather.forecast.map(({ date, temp, templow, condition, precipitation }) =>
    [date, temp, templow, condition, precipitation]), [
    ['2026-12-14', 5, -1, 'partlycloudy', 4],
    ['2026-12-15', 2, -3, 'lightning-rainy', 2],
    ['2026-12-16', 0, 0, 'partlycloudy', 0],
  ])
  assert.equal(weather.forecast[0].weekday, 'mandag')
})

test('wind already in km/h is kept and missing details stay empty', async (t) => {
  mockFetch(t, {
    properties: {
      meta: { units: { wind_speed: 'km/h' } },
      timeseries: [entry('2026-12-14T09:00:00Z', undefined, { details: { wind_speed: 12.4 } })],
    },
  })
  const { data, expires } = await fetchYrWeather(60, 11)
  assert.equal(expires, null)
  assert.equal(data.wind_speed, 12)
  assert.equal(data.temperature, null)
  assert.equal(data.humidity, null)
  assert.equal(data.wind_bearing, null)
  assert.equal(data.uv_index, null)
  assert.equal(data.precipitation, null)
  assert.equal(data.symbol, 'partlycloudy_day')
  assert.deepEqual(data.todayHourly, [])
})

test('an empty forecast gives no data and an HTTP error is reported', async (t) => {
  mockFetch(t, { properties: { timeseries: [] } })
  assert.equal((await fetchYrWeather(60, 11)).data, null)

  mockFetch(t, {}, { status: 429 })
  await assert.rejects(fetchYrWeather(60, 11), /Yr\.no API error 429/)
})
