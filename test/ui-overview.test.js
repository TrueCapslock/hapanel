import assert from 'node:assert/strict'
import { test } from 'node:test'
import { installDom, settle, mount, click, setValue, $, $$, layout } from './support/dom-env.js'

installDom()

// One Yr answer per latitude (as the request formats it); Nominatim answers are set per test.
const yrAnswers = new Map()
let nominatimAnswer = async () => json([])
const requests = []

function json(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

globalThis.fetch = async (input, options) => {
  const url = String(input)
  requests.push({ url, options })
  if (url.startsWith('https://api.met.no/')) {
    const lat = new URL(url).searchParams.get('lat')
    const answer = yrAnswers.get(lat)
    return answer ? answer(url) : json({ properties: { timeseries: [] } })
  }
  if (url.startsWith('https://nominatim.openstreetmap.org/')) return nominatimAnswer(url)
  throw new Error(`Unexpected request ${url}`)
}

const { store } = await import('../src/store.js')
const { Overview } = await import('../src/components/overview.js')
const { t: tr } = await import('../src/i18n.js')

function entry(time, temperature, { next1, next6, precipitation1, details = {} } = {}) {
  const data = { instant: { details: { air_temperature: temperature, ...details } } }
  if (next1) data.next_1_hours = { summary: { symbol_code: next1 }, details: { precipitation_amount: precipitation1 } }
  if (next6) data.next_6_hours = { summary: { symbol_code: next6 }, details: { precipitation_amount: 1 } }
  return { time, data }
}

// Oslo: three hours today (3, 5, -1 °C) and three forecast days.
const osloForecast = {
  properties: {
    meta: { units: { wind_speed: 'm/s' } },
    timeseries: [
      entry('2026-12-14T09:00:00Z', 2.6, {
        next1: 'clearsky_day', precipitation1: 0.4, next6: 'fair_day',
        details: { wind_speed: 5, relative_humidity: 81.6, wind_from_direction: 212.4, ultraviolet_index_clear_sky: 0.44 },
      }),
      entry('2026-12-14T12:00:00Z', 4.5, { next6: 'fair_day' }),
      entry('2026-12-14T15:00:00Z', -1.4, { next6: 'cloudy' }),
      entry('2026-12-15T12:00:00Z', 1.5, { next6: 'lightrainandthunder' }),
      entry('2026-12-16T12:00:00Z', 0, { next6: 'heavysnow' }),
    ],
  },
}

// Tromsø: a clear night with a single reading.
const tromsoForecast = {
  properties: { timeseries: [entry('2026-12-14T22:00:00Z', -7.2, { next1: 'clearsky_night' })] },
}

const OSLO = { name: 'Oslo', lat: 59.9139, lon: 10.7522, isHome: true }
const TROMSO = { name: 'Tromsø', lat: 69.6496, lon: 18.956 }
const BERGEN = { name: 'Bergen', lat: 60.3913, lon: 5.3221 }

yrAnswers.set('59.9139', async () => json(osloForecast))
yrAnswers.set('69.6496', async () => json(tromsoForecast))

async function waitFor(condition, message = 'condition') {
  for (let i = 0; i < 50; i++) {
    if (condition()) return
    await settle(1)
  }
  assert.fail(`Timed out waiting for ${message}`)
}

// Replaces the saved weather places and waits until their forecasts have been fetched.
async function useLocations(locations, { units = 'metric' } = {}) {
  store.applySettings({ weatherLocations: locations, units, language: 'english' })
  store.activeWeatherIndex = 0
  await waitFor(() => store.weatherLocations.every((loc) => !loc.loading), 'forecasts')
  await settle()
}

// Mounts the page inside #app-root, where the location picker is attached.
function renderPage(t) {
  const root = document.createElement('div')
  root.id = 'app-root'
  const page = Overview()
  root.append(page)
  mount(root)
  t.after(() => page._cleanup())
  return page
}

function pointer(target, type, init = {}) {
  target.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, ...init }))
}

const text = (el) => el.textContent.replace(/\s+/g, ' ').trim()
const slideNames = (page) => $$(page, '.hero-slide h1').map(text)

test('with no weather places the page shows placeholders and the add and refresh buttons', async (t) => {
  await useLocations([])
  const page = renderPage(t)

  assert.ok(page.classList.contains('weather-page'))
  assert.equal($$(page, '.skeleton-row').length, 5)
  assert.ok($(page, '.skeleton-hero'))
  assert.equal($$(page, '.hero-slide').length, 0)
  assert.equal($(page, '.weather-add').getAttribute('aria-label'), 'Add location')
  assert.equal($(page, '.weather-refresh').getAttribute('aria-label'), 'Refresh weather')
  assert.deepEqual($$(page, '.weather-tab').map(text), ['Today', 'Week'])

  click($(page, '.weather-refresh'))
  click($(page, '.weather-add'))
  assert.ok($(document, '#app-root .location-picker'), 'a first place can be added from here')
})

test('a home place without a Yr forecast falls back to the Home Assistant weather entity', async (t) => {
  const home = { name: 'Hytta', lat: 61.5, lon: 9.5, isHome: true }
  store.updateEntity('weather.home', {
    entity_id: 'weather.home',
    state: 'rainy',
    attributes: {
      friendly_name: 'Forecast Home', temperature: 70, temperature_unit: '°F', humidity: 50,
      wind_speed: 10, wind_speed_unit: 'm/s', wind_bearing: 90, uv_index: 8,
      forecast: [{ datetime: '2026-12-14T12:00:00Z', temperature: 72, templow: 60, condition: 'snowy', precipitation: 2 }],
    },
  })
  t.after(() => store.updateEntity('weather.home', null))
  await useLocations([home, OSLO])
  const page = renderPage(t)

  assert.equal(store.weatherLocations[0].weather, null, 'Yr had no data for the cabin')
  assert.deepEqual(slideNames(page), ['Hytta', 'Oslo'])
  assert.deepEqual($$(page, '.hero-temp').map(text), ['21.1°C', '3°C'])
  assert.equal(text($(page, '.hero-icon')), 'rainy')
  assert.deepEqual($$(page, '.forecast-row').map((row) => [text($(row, '.forecast-temp')), text($(row, '.forecast-icon'))]),
    [['22.2°C', 'weather_snowy']])

  click($(page, '.weather-tab[data-period="today"]'))
  assert.deepEqual($$(page, '.td-card').map((card) => [text($(card, '.td-card-value')), text($(card, '.td-card-unit'))]),
    [['36', 'km/h'], ['2', 'mm'], ['50', '%'], ['8', 'Very High']])
  assert.equal(text($(page, '.td-card-footer')), 'E arrow_upward')
})

test('a fetched Yr forecast is shown as current conditions and a daily forecast', async (t) => {
  requests.length = 0
  await useLocations([OSLO])
  assert.ok(requests.some(({ url }) => url === 'https://api.met.no/weatherapi/locationforecast/2.0/complete?lat=59.9139&lon=10.7522'))
  const page = renderPage(t)

  assert.deepEqual(slideNames(page), ['Oslo'])
  assert.equal(text($(page, '.hero-temp')), '3°C')
  assert.equal(text($(page, '.hero-icon')), 'sunny')
  assert.ok(!$(page, '.weather-hero').classList.contains('weather-hero--night'))
  assert.equal($(page, '.weather-refresh').disabled, false)
  assert.ok(!$(page, '.weather-refresh').classList.contains('loading'))

  assert.ok($(page, '.weather-tab[data-period="week"]').classList.contains('active'), 'the week is shown first')
  assert.deepEqual($$(page, '.forecast-row').map((row) => [
    text($(row, '.forecast-date')), text($(row, '.forecast-day')), text($(row, '.forecast-temp')), text($(row, '.forecast-icon')),
  ]), [
    ['14.12', 'Monday', '5°C', 'partly_cloudy_day'],
    ['15.12', 'Tuesday', '2°C', 'thunderstorm'],
    ['16.12', 'Wednesday', '0°C', 'weather_snowy'],
  ])
})

test('several places become carousel slides and the dots switch between them', async (t) => {
  await useLocations([OSLO, TROMSO])
  const page = renderPage(t)

  assert.deepEqual(slideNames(page), ['Oslo', 'Tromsø'])
  assert.deepEqual($$(page, '.hero-temp').map(text), ['3°C', '-7°C'])
  const dots = $$(page, '.hero-dots span')
  assert.deepEqual(dots.map((dot) => dot.className), ['active', ''])

  click(dots[1])
  assert.equal(store.activeWeatherIndex, 1)
  await settle()
  assert.equal($(page, '.hero-carousel').style.getPropertyValue('--hero-index'), '1')
  assert.deepEqual($$(page, '.hero-dots span').map((dot) => dot.className), ['', 'active'])
  assert.ok($(page, '.weather-hero').classList.contains('weather-hero--night'), 'Tromsø is a clear night')
  assert.deepEqual($$(page, '.forecast-row .forecast-temp').map(text), ['-7°C'], 'the forecast follows the active place')

  store.removeWeatherLocation(1)
  await settle()
  assert.deepEqual(slideNames(page), ['Oslo'], 'removing a place in settings updates the carousel')
  assert.equal($$(page, '.hero-dots span').length, 1)
})

test('swiping the hero sideways moves to the neighbouring place and short drags snap back', async (t) => {
  await useLocations([OSLO, TROMSO])
  const page = renderPage(t)
  const slide = () => $(page, '.hero-slide')
  const track = () => $(page, '.hero-carousel')

  // A short drag follows the finger, then snaps back.
  pointer(slide(), 'pointerdown', { clientX: 300, clientY: 100 })
  pointer(slide(), 'pointermove', { clientX: 270, clientY: 102 })
  assert.ok(track().classList.contains('dragging'))
  assert.equal(track().style.transform, 'translateX(calc(-0% + -30px))')
  pointer(slide(), 'pointerup', { clientX: 270, clientY: 102 })
  assert.equal(store.activeWeatherIndex, 0)
  assert.ok(!track().classList.contains('dragging'))
  assert.equal(track().style.transform, '')

  // Dragging past the first place is resisted.
  pointer(slide(), 'pointerdown', { clientX: 300, clientY: 100 })
  pointer(slide(), 'pointermove', { clientX: 400, clientY: 100 })
  const resisted = Number(track().style.transform.match(/\+ ([\d.]+)px/)[1])
  assert.ok(Math.abs(resisted - 28) < 1e-9, `100px is resisted to 28px, got ${resisted}`)
  pointer(slide(), 'pointerup', { clientX: 400, clientY: 100 })
  assert.equal(store.activeWeatherIndex, 0)

  // Vertical movement is scrolling, not swiping.
  pointer(slide(), 'pointerdown', { clientX: 300, clientY: 100 })
  pointer(slide(), 'pointermove', { clientX: 280, clientY: 200 })
  assert.ok(!track().classList.contains('dragging'))
  pointer(slide(), 'pointerup', { clientX: 280, clientY: 200 })
  assert.equal(store.activeWeatherIndex, 0)

  // Presses on the buttons do not start a swipe.
  pointer($(page, '.weather-refresh'), 'pointerdown', { clientX: 300, clientY: 100 })
  pointer(slide(), 'pointerup', { clientX: 100, clientY: 100 })
  assert.equal(store.activeWeatherIndex, 0)

  // A long swipe to the left shows the next place.
  pointer(slide(), 'pointerdown', { clientX: 300, clientY: 100 })
  pointer(slide(), 'pointermove', { clientX: 200, clientY: 105 })
  pointer(slide(), 'pointerup', { clientX: 200, clientY: 105 })
  assert.equal(store.activeWeatherIndex, 1)
  await settle()
  assert.deepEqual($$(page, '.hero-dots span').map((dot) => dot.className), ['', 'active'])

  // An interrupted drag is put back.
  pointer(slide(), 'pointerdown', { clientX: 300, clientY: 100 })
  pointer(slide(), 'pointermove', { clientX: 260, clientY: 100 })
  pointer(slide(), 'pointercancel')
  assert.equal(track().style.transform, '')
  assert.ok(!track().classList.contains('dragging'))
})

test('the refresh button fetches the active place again and shows the new conditions', async (t) => {
  await useLocations([OSLO, TROMSO])
  store.activeWeatherIndex = 1
  const page = renderPage(t)
  await settle()

  let release
  const warmer = { properties: { timeseries: [entry('2026-12-14T23:00:00Z', -2.2, { next1: 'cloudy' })] } }
  yrAnswers.set('69.6496', () => new Promise((resolve) => { release = () => resolve(json(warmer)) }))
  t.after(() => yrAnswers.set('69.6496', async () => json(tromsoForecast)))
  requests.length = 0

  click($(page, '.weather-refresh'))
  assert.deepEqual(requests.map(({ url }) => new URL(url).searchParams.get('lat')), ['69.6496'], 'only the active place is fetched')
  assert.equal(store.activeWeatherLocation.loading, true)
  click($(page, '.weather-refresh'))
  assert.equal(requests.length, 1, 'a second press while loading is ignored')

  await waitFor(() => release, 'the request')
  release()
  await waitFor(() => !store.activeWeatherLocation.loading, 'the refresh')
  await settle()
  assert.deepEqual($$(page, '.hero-temp').map(text), ['3°C', '-2°C'])
  assert.equal(text($$(page, '.hero-icon')[1]), 'cloud')
  assert.ok(!$(page, '.weather-hero').classList.contains('weather-hero--night'))
})

test('a newly added place shows a busy refresh button until its forecast arrives', async (t) => {
  await useLocations([OSLO])
  const page = renderPage(t)
  let release
  yrAnswers.set('60.3913', () => new Promise((resolve) => { release = () => resolve(json(osloForecast)) }))
  t.after(() => yrAnswers.delete('60.3913'))

  store.addWeatherLocation(BERGEN.lat, BERGEN.lon, BERGEN.name)
  await settle()
  assert.deepEqual(slideNames(page), ['Oslo', 'Bergen'])
  assert.equal($$(page, '.hero-temp').map(text)[1], '--')
  const refresh = $(page, '.weather-refresh')
  assert.ok(refresh.classList.contains('loading'))
  assert.equal(refresh.disabled, true)

  await waitFor(() => release, 'the request')
  release()
  await waitFor(() => !store.activeWeatherLocation.loading, 'the forecast')
  await settle()
  assert.equal($$(page, '.hero-temp').map(text)[1], '3°C')
  assert.ok(!$(page, '.weather-refresh').classList.contains('loading'))
  assert.equal($(page, '.weather-refresh').disabled, false)
})

test('the refresh button looks busy while a place that already has a forecast is refreshed', async (t) => {
  await useLocations([OSLO])
  const page = renderPage(t)
  yrAnswers.set('59.9139', () => new Promise(() => {}))
  t.after(() => yrAnswers.set('59.9139', async () => json(osloForecast)))

  click($(page, '.weather-refresh'))
  await settle()
  assert.ok($(page, '.weather-refresh').classList.contains('loading'))
  assert.equal($(page, '.weather-refresh').disabled, true)
})

test('when Yr fails for a new place it keeps placeholders and can be refreshed again', async (t) => {
  yrAnswers.set('60.3913', async () => json({ error: 'down' }, 503))
  t.after(() => yrAnswers.delete('60.3913'))
  await useLocations([OSLO])
  const page = renderPage(t)

  store.addWeatherLocation(BERGEN.lat, BERGEN.lon, BERGEN.name)
  await waitFor(() => store.activeWeatherLocation.error, 'the failure')
  await settle()
  assert.equal(store.activeWeatherLocation.error, 'Yr.no API error 503')
  assert.deepEqual(slideNames(page), ['Oslo', 'Bergen'])
  assert.deepEqual($$(page, '.hero-temp').map(text), ['3°C', '--'])
  assert.equal($$(page, '.forecast-row').length, 0, 'no forecast is invented for a place other than home')
  assert.equal($(page, '.weather-refresh').disabled, false)
  assert.ok(!$(page, '.weather-refresh').classList.contains('loading'))
  assert.deepEqual($$(page, '.hero-error').map(text), [tr('weather.load_failed')], 'only the failing place says so')

  yrAnswers.set('60.3913', async () => json(osloForecast))
  click($(page, '.weather-refresh'))
  await waitFor(() => store.activeWeatherLocation.weather, 'the retry')
  await settle()
  assert.deepEqual($$(page, '.hero-temp').map(text), ['3°C', '3°C'])
  assert.equal($$(page, '.forecast-row').length, 3)
  assert.equal($$(page, '.hero-error').length, 0, 'the message goes away once the forecast arrives')
})

test('switching to a place whose forecast fails again leaves the refresh button usable', async (t) => {
  yrAnswers.set('60.3913', async () => json({ error: 'down' }, 503))
  t.after(() => yrAnswers.delete('60.3913'))
  await useLocations([OSLO, BERGEN])
  const page = renderPage(t)
  // Like a real network, the second failure arrives after the page has drawn the busy button.
  let failAgain
  yrAnswers.set('60.3913', () => new Promise((resolve) => { failAgain = () => resolve(json({ error: 'down' }, 503)) }))

  click($$(page, '.hero-dots span')[1])
  await settle()
  assert.equal($(page, '.weather-refresh').disabled, true, 'busy while fetching')
  failAgain()
  await waitFor(() => !store.activeWeatherLocation.loading, 'the failed retry')
  await settle()
  assert.equal($(page, '.weather-refresh').disabled, false)
})

test('adding a place searches Nominatim and choosing a result adds it and closes the picker', async (t) => {
  await useLocations([OSLO])
  const page = renderPage(t)
  const searches = []
  nominatimAnswer = async (url) => {
    searches.push(url)
    return json([
      { lat: '60.3913', lon: '5.3221', display_name: 'Bergen, Vestland, Norway' },
      { lat: '51.5', lon: '-0.12', display_name: '<b>London</b>, England' },
    ])
  }
  t.after(() => { nominatimAnswer = async () => json([]) })

  click($(page, '.weather-add'))
  const picker = $(document, '.location-picker')
  assert.ok(picker, 'the picker opens')
  assert.ok(picker.closest('#app-root') === $(document, '#app-root'), 'the picker is attached to #app-root')
  assert.equal(text($(picker, 'h1')), 'Add Location')
  assert.equal(text($(picker, 'label[for="loc-search"]')), 'Search for a city or place')
  const input = $(picker, '#loc-search')
  await settle()
  assert.ok(document.activeElement === input, 'the search field is focused')

  setValue(input, 'B', 'input')
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  await settle()
  assert.equal(searches.length, 0, 'one letter is not searched')

  input.value = 'Bergen sentrum'
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  assert.equal(text($(picker, '.loc-results')), 'Searching…')
  await waitFor(() => $$(picker, '.loc-result').length, 'results')
  assert.equal(searches[0], 'https://nominatim.openstreetmap.org/search?q=Bergen%20sentrum&format=json&limit=5&accept-language=en')

  const results = $$(picker, '.loc-result')
  assert.deepEqual(results.map((btn) => [text($(btn, 'strong')), text($(btn, 'small'))]), [
    ['Bergen', 'Vestland, Norway'],
    ['<b>London</b>', 'England'],
  ])
  assert.ok(!$(picker, '.loc-result b'), 'place names are escaped')

  click(results[0])
  assert.ok(!$(document, '.location-picker'), 'the picker closes')
  assert.deepEqual(store.weatherLocations.map(({ name, lat, lon }) => [name, lat, lon]),
    [['Oslo', 59.9139, 10.7522], ['Bergen', 60.3913, 5.3221]])
  assert.equal(store.activeWeatherIndex, 1)
  await settle()
  assert.deepEqual(slideNames(page), ['Oslo', 'Bergen'])
  assert.deepEqual($$(page, '.hero-dots span').map((dot) => dot.className), ['', 'active'])
})

test('the location search waits for typing to pause, falls back and reports failures', async (t) => {
  await useLocations([OSLO])
  const page = renderPage(t)
  const searches = []
  let answers = []
  nominatimAnswer = async (url) => {
    searches.push(url)
    return answers.shift()?.() ?? json([])
  }
  t.after(() => { nominatimAnswer = async () => json([]) })

  click($(page, '.weather-add'))
  const picker = $(document, '.location-picker')
  const input = $(picker, '#loc-search')

  setValue(input, 'Tr')
  setValue(input, 'Trom')
  setValue(input, 'Tromsø')
  await settle()
  assert.equal(searches.length, 0, 'nothing is searched while typing')
  await new Promise((resolve) => setTimeout(resolve, 450))
  await waitFor(() => text($(picker, '.loc-results')) === 'No results', 'the empty result')
  assert.equal(searches.length, 1, 'only the last text is searched')
  assert.ok(searches[0].includes('q=Troms%C3%B8&'))

  answers = [() => json({}, 500), () => json([{ lat: '69.6496', lon: '18.956', display_name: 'Tromsø' }])]
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  await waitFor(() => $$(picker, '.loc-result').length, 'the fallback result')
  assert.ok(searches[1].startsWith('https://nominatim.openstreetmap.org/search?'))
  assert.ok(searches[2].startsWith('https://nominatim.openstreetmap.org/search.php?'), 'the second address is tried')
  assert.equal(text($(picker, '.loc-result small')), '')

  answers = [() => json({}, 502), () => json({}, 503)]
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  const error = $(picker, '.loc-error')
  await waitFor(() => error.style.display === 'block', 'the error')
  assert.equal(error.textContent, 'Search failed (503)')
  assert.equal($(picker, '.loc-results').innerHTML, '')

  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  click($(picker, '#loc-cancel'))
  assert.ok(!$(document, '.location-picker'), 'cancel closes the picker')
  assert.equal(store.weatherLocations.length, 1, 'nothing was added')
})

test('the Today tab shows current details and an hourly temperature chart', async (t) => {
  await useLocations([OSLO])
  const page = renderPage(t)

  click($(page, '.weather-tab[data-period="today"]'))
  assert.ok($(page, '.weather-tab[data-period="today"]').classList.contains('active'))
  assert.ok(!$(page, '.weather-tab[data-period="week"]').classList.contains('active'))
  assert.ok(!$(page, '.forecast-list'))

  const cards = $$(page, '.td-card').map((card) => [
    text($(card, '.td-card-value')), text($(card, '.td-card-unit')), text($(card, '.td-card-footer')),
  ])
  assert.deepEqual(cards, [
    ['18', 'km/h', 'SW arrow_upward'],
    ['0', 'mm', 'Rain'],
    ['82', '%', 'Humidity'],
    ['0.4', 'Low', 'UV Index'],
  ])
  assert.equal($(page, '.td-card-footer .material-symbols-rounded').style.transform, 'rotate(392deg)', 'the arrow points downwind')

  const chart = $(page, 'svg.temp-chart')
  assert.equal(chart.getAttribute('aria-label'), 'Temperature chart')
  assert.equal($$(chart, 'circle').length, 3, 'one dot per hour')
  assert.equal(text($(page, '.td-graph-header')), 'Today H 5°C L -1°C')
  const firstHour = new Date('2026-12-14T09:00:00Z').getHours()
  assert.equal(text($(chart, 'text.chart-label')), String(firstHour))

  click($(page, '.weather-tab[data-period="week"]'))
  assert.ok(!$(page, '.today-detail'))
  assert.equal($$(page, '.forecast-row').length, 3)
})

test('touching the temperature chart shows the nearest hour in a tooltip', async (t) => {
  await useLocations([OSLO])
  const page = renderPage(t)
  click($(page, '.weather-tab[data-period="today"]'))
  const wrap = $(page, '.chart-svg-wrap')
  const tooltip = $(page, '.chart-tooltip')
  layout($(page, 'svg.temp-chart'), { left: 100, width: 800, height: 360 })
  const hour = (iso) => `${String(new Date(iso).getHours()).padStart(2, '0')}:00`

  assert.equal(tooltip.style.display, 'none')
  // The middle hour sits at x = 218 of 400, i.e. 436px into the double-size chart.
  pointer($(page, 'svg.temp-chart'), 'pointerdown', { clientX: 100 + 430 })
  assert.equal(tooltip.style.display, 'block')
  assert.equal(tooltip.textContent, `5°C · ${hour('2026-12-14T12:00:00Z')}`)
  assert.equal(tooltip.style.left, '436px')
  assert.equal(tooltip.style.top, '92px')

  pointer(wrap, 'pointermove', { clientX: 100 + 790, buttons: 0 })
  assert.ok(tooltip.textContent.startsWith('5°C'), 'hovering without pressing does not move the tooltip')
  pointer(wrap, 'pointermove', { clientX: 100 + 790, buttons: 1 })
  assert.equal(tooltip.textContent, `-1°C · ${hour('2026-12-14T15:00:00Z')}`)

  pointer(tooltip, 'pointerdown', { clientX: 100 })
  assert.ok(tooltip.textContent.startsWith('-1°C'), 'presses on the tooltip itself are ignored')

  pointer(wrap, 'pointerleave', { bubbles: false })
  assert.equal(tooltip.style.display, 'none')
})

test('the Today tab says when there are not enough hours for a chart', async (t) => {
  await useLocations([TROMSO])
  const page = renderPage(t)
  click($(page, '.weather-tab[data-period="today"]'))

  assert.ok(!$(page, 'svg.temp-chart'))
  assert.equal(text($(page, '.td-graph-empty')), 'No hourly data')
  assert.deepEqual($$(page, '.td-graph-header span').map(text), ['Today', 'H -7°C L -7°C'])
  assert.deepEqual($$(page, '.td-card-value').map(text), ['--', '--', '--', '--'])
})

test('imperial units convert temperatures, wind and rain', async (t) => {
  await useLocations([OSLO])
  const page = renderPage(t)
  store.units = 'imperial'
  t.after(() => { store.units = 'metric' })
  await settle()

  assert.equal(text($(page, '.hero-temp')), '37.4°F')
  assert.deepEqual($$(page, '.forecast-temp').map(text), ['41°F', '35.6°F', '32°F'])

  click($(page, '.weather-tab[data-period="today"]'))
  assert.deepEqual($$(page, '.td-card').slice(0, 2).map((card) => [text($(card, '.td-card-value')), text($(card, '.td-card-unit'))]),
    [['11', 'mph'], ['0', 'in']])
  assert.equal(text($(page, '.td-graph-header')), 'Today H 41°F L 30°F')
})

test('the page is shown in Norwegian when that language is chosen', async (t) => {
  await useLocations([OSLO])
  store.language = 'norwegian'
  t.after(() => { store.language = 'english' })
  const page = renderPage(t)

  assert.deepEqual($$(page, '.weather-tab').map(text), ['I dag', 'Uke'])
  assert.equal($(page, '.weather-add').getAttribute('aria-label'), 'Legg til sted')
  assert.deepEqual($$(page, '.forecast-day').map(text), ['mandag', 'tirsdag', 'onsdag'])

  click($(page, '.weather-tab[data-period="today"]'))
  assert.deepEqual($$(page, '.td-card-footer').slice(1).map(text), ['Regn', 'Fuktighet', 'UV-indeks'])
  assert.equal(text($(page, '.td-card-unit')), 'km/t')

  click($(page, '.weather-add'))
  assert.equal(text($(document, '.location-picker h1')), 'Legg til sted')
  assert.equal(text($(document, '#loc-cancel')), 'Avbryt')
})

test('after cleanup the page ignores store changes and swipes', async (t) => {
  await useLocations([OSLO, TROMSO])
  const root = document.createElement('div')
  root.id = 'app-root'
  const page = Overview()
  root.append(page)
  mount(root)
  const before = page.innerHTML

  page._cleanup()
  store.units = 'imperial'
  t.after(() => { store.units = 'metric' })
  store.activeWeatherIndex = 1
  await settle()
  assert.equal(page.innerHTML, before, 'no re-render after cleanup')

  store.activeWeatherIndex = 0
  const slide = $(page, '.hero-slide')
  pointer(slide, 'pointerdown', { clientX: 300, clientY: 100 })
  pointer(slide, 'pointermove', { clientX: 150, clientY: 100 })
  pointer(slide, 'pointerup', { clientX: 150, clientY: 100 })
  assert.equal(store.activeWeatherIndex, 0, 'swipes no longer change place')
  assert.ok(!$(page, '.hero-carousel').classList.contains('dragging'))
})
