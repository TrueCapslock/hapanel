import { store, onChange } from '../store.js'
import { t } from '../i18n.js'
import { displayTemperature } from '../units.js'

// 21.5 → "21.5°": the unit is left out on the cards.
function degrees(value, unit) {
  const converted = displayTemperature(value, unit)
  return converted == null ? '--' : converted + '°'
}

const menuItems = [
  { view: 'overview', label: 'menu.weather', icon: 'partly_cloudy_day', detail: 'menu.weather_detail' },
  { view: 'lights', label: 'menu.lighting', icon: 'lightbulb', detail: 'menu.lighting_detail' },
  { view: 'thermostats', label: 'menu.hvac', icon: 'device_thermostat', detail: 'menu.hvac_detail' },
]

function isClimate(entity) {
  return entity.entity_id.startsWith('climate.')
}

// Sensors that can show the indoor temperature: thermostats and temperature sensors.
export function indoorSensors() {
  return store.entities.filter((entity) => isClimate(entity)
    ? entity.attributes?.current_temperature != null
    : entity.entity_id.startsWith('sensor.') && entity.attributes?.device_class === 'temperature')
}

// The chosen sensor, or the first real thermostat that reports a temperature (not the demo one).
export function indoorTemperature() {
  const id = store.indoorSensor
  const entity = id
    ? store.entities.find((candidate) => candidate.entity_id === id)
    : store.getEntitiesByDomain('climate').find((candidate) => !candidate.isDemo && candidate.attributes?.current_temperature != null)
  if (!entity) return null
  const value = isClimate(entity) ? entity.attributes?.current_temperature : entity.state
  const unit = isClimate(entity) ? store.temperatureUnit : entity.attributes?.unit_of_measurement || store.temperatureUnit
  const label = degrees(value, unit)
  if (label === '--') return null
  return { label, name: entity.attributes?.friendly_name || entity.entity_id }
}

// The home place's forecast, or Home Assistant's own weather when there is none yet.
function homeTemperature() {
  const places = store.weatherLocations
  const home = places.find((place) => place.isHome) || places[0]
  if (home?.weather?.temperature != null) return { label: degrees(home.weather.temperature, '°C'), name: home.name }
  if (home && !home.isHome) return null
  const weather = store.getEntitiesByDomain('weather')[0]
  const value = weather?.attributes?.temperature
  if (value == null) return null
  return { label: degrees(value, weather.attributes.temperature_unit || store.temperatureUnit), name: home?.name || t('app.home') }
}

// Lights taken off the floor plan are not counted, as they are not in the Lighting list either.
function lightCounts() {
  const hidden = new Set(store.rooms.flatMap((room) => Object.entries(room.entityIds).filter(([, entry]) => entry.hidden).map(([id]) => id)))
  const lights = store.getEntitiesByDomain('light').filter((light) => !hidden.has(light.entity_id))
  if (!lights.length) return null
  return { on: lights.filter((light) => light.state === 'on').length, total: lights.length }
}

// The big value on a card, with an optional line of small text under it; null when there is nothing to show.
function cardValue(view) {
  if (view === 'overview') {
    const weather = homeTemperature()
    return weather && { value: weather.label }
  }
  if (view === 'lights') {
    const lights = lightCounts()
    return lights && { value: String(lights.on), suffix: t('home.lights_suffix', lights) }
  }
  const indoor = indoorTemperature()
  return indoor && { value: indoor.label }
}

export function HomePage() {
  const el = document.createElement('div')
  el.className = 'page home-page'
  el.innerHTML = `
    <section class="home-hero">
      <div>
        <p class="home-kicker">${t('home.kicker')}</p>
        <h1>${t('home.title')}</h1>
      </div>
      <button class="home-settings-btn" type="button" aria-label="${t('home.settings')}"><span class="material-symbols-rounded">settings</span></button>
    </section>
    <section class="home-menu" aria-label="${t('home.menu')}">
      ${menuItems.map((item) => `
        <button class="home-menu-card" type="button" data-view="${item.view}">
          <span class="material-symbols-rounded home-menu-icon" aria-hidden="true">${item.icon}</span>
          <span class="home-menu-value" hidden><span class="home-menu-number"></span> <span class="home-menu-suffix"></span></span>
          <strong>${t(item.label)}</strong>
          <small>${t(item.detail)}</small>
        </button>
      `).join('')}
    </section>
  `

  function update() {
    for (const item of menuItems) {
      const status = cardValue(item.view)
      const valueEl = el.querySelector(`[data-view="${item.view}"] .home-menu-value`)
      const number = valueEl.querySelector('.home-menu-number')
      const suffix = valueEl.querySelector('.home-menu-suffix')
      valueEl.hidden = !status
      if (number.textContent !== (status?.value ?? '')) number.textContent = status?.value ?? ''
      if (suffix.textContent !== (status?.suffix ?? '')) suffix.textContent = status?.suffix ?? ''
    }
  }

  el.querySelectorAll('[data-view]').forEach((btn) => {
    btn.addEventListener('click', () => store.navigate(btn.dataset.view))
  })

  el.querySelector('.home-settings-btn').addEventListener('click', () => store.navigate('settings'))

  update()
  const unsubscribe = onChange(update)
  el._cleanup = () => unsubscribe()

  return el
}
