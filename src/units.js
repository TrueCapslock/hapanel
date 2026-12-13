import { store } from './store.js'

export function displayTemperatureUnit() {
  return store.units === 'imperial' ? '°F' : '°C'
}

function convertTemperature(value, from, to) {
  if (value == null || value === '' || !Number.isFinite(Number(value))) return null
  const number = Number(value)
  const fahrenheit = (unit) => unit === '°F' || unit === 'F'
  if (fahrenheit(from) === fahrenheit(to)) return number
  return fahrenheit(from) ? (number - 32) * 5 / 9 : number * 9 / 5 + 32
}

export function displayTemperature(value, from = store.temperatureUnit) {
  const converted = convertTemperature(value, from, displayTemperatureUnit())
  return converted == null ? null : Math.round(converted * 10) / 10
}

export function nativeTemperature(value) {
  return convertTemperature(value, displayTemperatureUnit(), store.temperatureUnit)
}

export function temperatureLabel(value, from) {
  const converted = displayTemperature(value, from)
  return converted == null ? '--' : converted + displayTemperatureUnit()
}

export function displayWind(value, from = 'km/h') {
  if (value == null || !Number.isFinite(Number(value))) return null
  const kmh = Number(value) * ({ 'm/s': 3.6, mph: 1.609344, kn: 1.852, 'ft/s': 1.09728 }[from] ?? 1)
  return Math.round(store.units === 'imperial' ? kmh / 1.609344 : kmh)
}

export function displayPrecipitation(value, from = 'mm') {
  if (value == null || !Number.isFinite(Number(value))) return null
  const mm = Number(value) * (from === 'in' ? 25.4 : 1)
  return Math.round((store.units === 'imperial' ? mm / 25.4 : mm) * 100) / 100
}
