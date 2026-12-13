import { locale } from '../i18n.js'
function symbolToCondition(symbol) {
  const s = symbol?.replace(/_(day|night)$/, '') || ''
  const map = {
    clearsky: 'sunny',
    cloudy: 'cloudy',
    fair: 'partlycloudy',
    fog: 'fog',
    heavyrain: 'rainy',
    heavyrainandthunder: 'lightning-rainy',
    heavyrainshowers: 'rainy',
    heavysleet: 'snowy-rainy',
    heavysnow: 'snowy',
    lightrain: 'rainy',
    lightrainandthunder: 'lightning-rainy',
    lightrainshowers: 'rainy',
    lightsleet: 'snowy-rainy',
    lightsnow: 'snowy',
    partlycloudy: 'partlycloudy',
    rain: 'rainy',
    rainandthunder: 'lightning-rainy',
    rainshowers: 'rainy',
    sleet: 'snowy-rainy',
    snow: 'snowy',
  }
  return map[s] || 'partlycloudy'
}

function parseTimeseries(data) {
  const ts = data?.properties?.timeseries || []
  if (!ts.length) return null

  const units = data?.properties?.meta?.units || {}
  const todayStr = ts[0]?.time?.slice(0, 10) || new Date().toISOString().slice(0, 10)
  const windUnit = units.wind_speed || 'm/s'

  const first = ts[0]
  const instant = first.data.instant?.details || {}
  const next1 = first.data.next_1_hours
  const next6 = first.data.next_6_hours
  const next12 = first.data.next_12_hours
  const period = next1 || next6 || next12 || {}
  const symbol = period?.summary?.symbol_code || 'partlycloudy_day'
  const currentTemp = instant.air_temperature

  const windSpeed = instant.wind_speed != null
    ? Math.round(windUnit === 'm/s' ? instant.wind_speed * 3.6 : instant.wind_speed)
    : null

  const daily = {}
  const todayHourly = []
  for (const entry of ts) {
    const d = entry.time?.slice(0, 10)
    if (!d) continue
    if (!daily[d]) {
      daily[d] = { min: Infinity, max: -Infinity, precip: 0, count: 0, symbols: {} }
    }
    const det = entry.data?.instant?.details || {}
    const temp = det.air_temperature
    const p = entry.data?.next_6_hours?.details?.precipitation_amount
      ?? entry.data?.next_1_hours?.details?.precipitation_amount
      ?? 0
    const sym = entry.data?.next_6_hours?.summary?.symbol_code
      ?? entry.data?.next_1_hours?.summary?.symbol_code
      ?? ''

    if (temp != null) {
      if (temp < daily[d].min) daily[d].min = temp
      if (temp > daily[d].max) daily[d].max = temp
    }
    daily[d].precip = Math.max(daily[d].precip, Number(p) || 0)
    daily[d].count++
    if (sym) {
      daily[d].symbols[sym] = (daily[d].symbols[sym] || 0) + 1
    }

    if (d === todayStr && temp != null) {
      todayHourly.push({ time: entry.time, temp: Math.round(temp) })
    }
  }

  const forecast = Object.entries(daily).slice(0, 7).map(([date, day]) => {
    const dominant = Object.entries(day.symbols).sort((a, b) => b[1] - a[1])[0]?.[0] || ''
    return {
      date,
      weekday: new Date(date).toLocaleDateString(locale(), { weekday: 'long' }),
      temp: Math.round(day.max ?? currentTemp ?? 20),
      templow: Math.round(day.min ?? (currentTemp ?? 20) - 6),
      condition: symbolToCondition(dominant),
      precipitation: Math.round(day.precip),
    }
  })

  return {
    temperature: currentTemp != null ? Math.round(currentTemp) : null,
    condition: symbolToCondition(symbol),
    location: '',
    humidity: instant.relative_humidity != null ? Math.round(instant.relative_humidity) : null,
    wind_speed: windSpeed,
    wind_bearing: instant.wind_from_direction != null ? Math.round(instant.wind_from_direction) : null,
    precipitation: period?.details?.precipitation_amount != null
      ? Math.round(period.details.precipitation_amount) : null,
    uv_index: instant.ultraviolet_index_clear_sky != null
      ? Math.round(instant.ultraviolet_index_clear_sky * 10) / 10 : null,
    forecast,
    symbol,
    todayHourly,
  }
}

export async function fetchYrWeather(lat, lon) {
  const url = `https://api.met.no/weatherapi/locationforecast/2.0/complete?lat=${lat.toFixed(4)}&lon=${lon.toFixed(4)}`
  const res = await fetch(url, { cache: 'no-store' })
  if (!res.ok) throw new Error(`Yr.no API error ${res.status}`)
  const data = await res.json()
  const parsed = parseTimeseries(data)
  const expires = res.headers.get('Expires')
  return { data: parsed, expires: expires ? new Date(expires).getTime() : null }
}
