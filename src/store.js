import { HAClient } from './api/ha-client.js'
import { saveUrl } from './api/auth.js'
import { defaultExcludedEntities, defaultWallPanel, excludeMatcher, homeFirst, validateSettings } from './settings-data.js'
import { fetchYrWeather } from './api/yr.js'
import { validatePoints } from './api/schedules.js'
import { t } from './i18n.js'

function loadSettings() {
  try {
    const raw = localStorage.getItem('hapanel_settings')
    if (raw) return validateSettings(JSON.parse(raw))
  } catch {
    return {}
  }
  return {}
}

const saved = loadSettings()
const demoThermostatId = 'climate.dummy_thermostat'

const defaultRooms = [
  { name: 'Bad 1', entityIds: {} },
  { name: 'Bad 2', entityIds: {} },
  { name: 'Soverom 1', entityIds: {} },
  { name: 'Soverom 2', entityIds: {} },
  { name: 'Entre', entityIds: {} },
  { name: 'Bod', entityIds: {} },
  { name: 'Stue/kjøkken', entityIds: {} },
]

const state = {
  client: null,
  entities: [],
  showConnectionDialog: false,
  connectionUrl: '',
  online: false,
  lastDeviceUpdate: null,
  timeZone: undefined,
  connecting: false,
  temperatureUnit: '°C',
  demoMode: 'auto',
  demoTarget: null,
  demoSchedule: [],
  connected: false,
  sidebarOpen: false,
  currentView: 'home',
  selectedClimateId: null,
  error: null,
  toast: null,
  toastAction: null,
  _toastTimer: null,
  latitude: null,
  longitude: null,
  entityAreaMap: null,
  language: saved.language || 'english',
  units: saved.units || 'metric',
  weatherLocations: loadWeatherLocations(),
  activeWeatherIndex: 0,
  _weatherRefreshTimer: null,
  rooms: loadRooms(),
  wallPanel: saved.wallPanel ?? { ...defaultWallPanel },
  excludedEntities: saved.excludedEntities ?? [...defaultExcludedEntities],
  indoorSensor: saved.indoorSensor ?? null,
}

function settingsData() {
  return {
    language: state.language,
    units: state.units,
    weatherLocations: state.weatherLocations.map(({ name, lat, lon, isHome }) => ({ name, lat, lon, isHome })),
    rooms: state.rooms,
    wallPanel: state.wallPanel,
    excludedEntities: state.excludedEntities,
    indoorSensor: state.indoorSensor,
  }
}

// Entities matching the exclude list are left out everywhere in the panel.
let isExcluded = () => false
function refreshExcluded() {
  isExcluded = excludeMatcher(state.excludedEntities)
}

function saveSettings() {
  localStorage.setItem('hapanel_settings', JSON.stringify(settingsData()))
}

function loadWeatherLocations() {
  if (saved.weatherLocations) return saved.weatherLocations
  try {
    const raw = localStorage.getItem('hapanel_weather_locations')
    if (raw) return validateSettings({ weatherLocations: JSON.parse(raw) }).weatherLocations
  } catch {
    return []
  }
  return []
}

function loadRooms() {
  return saved.rooms ?? defaultRooms.map((r) => ({ ...r, entityIds: {} }))
}

window.__language__ = state.language

refreshExcluded()

const listeners = new Set()

function notify() {
  if (notify.pending) return
  notify.pending = true
  requestAnimationFrame(() => {
    notify.pending = false
    ;[...listeners].forEach((fn) => fn())
  })
}

export function onChange(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

export const store = {
  get entities() { return state.entities.filter((e) => !isExcluded(e.entity_id)) },
  get excludedEntities() { return state.excludedEntities },
  get indoorSensor() { return state.indoorSensor },
  get hiddenEntityCount() { return state.entities.filter((e) => isExcluded(e.entity_id)).length },
  get connected() { return state.connected },
  get showConnectionDialog() { return state.showConnectionDialog },
  get connectionUrl() { return state.connectionUrl },
  get online() { return state.online },
  get lastDeviceUpdate() { return state.lastDeviceUpdate },
  get timeZone() { return state.timeZone },
  get wallPanel() { return state.wallPanel },
  get connecting() { return state.connecting },
  get temperatureUnit() { return state.temperatureUnit },
  get currentView() { return state.currentView },
  get selectedClimateId() { return state.selectedClimateId },
  get sidebarOpen() { return state.sidebarOpen },
  get error() { return state.error },
  get toast() { return state.toast },
  get toastAction() { return state.toastAction },
  get entityAreaMap() { return state.entityAreaMap },
  get language() { return state.language },
  get units() { return state.units },
  get rooms() { return state.rooms },
  get weatherLocations() { return state.weatherLocations },
  get activeWeatherIndex() { return state.activeWeatherIndex },
  get activeWeatherLocation() { return state.weatherLocations[state.activeWeatherIndex] || null },

  set connectionUrl(v) { state.connectionUrl = v; notify() },
  set language(v) { state.language = v; window.__language__ = v; saveSettings(); notify() },
  set units(v) { state.units = v; saveSettings(); notify() },
  set activeWeatherIndex(v) {
    state.activeWeatherIndex = Math.max(0, Math.min(v, state.weatherLocations.length - 1))
    const loc = state.weatherLocations[state.activeWeatherIndex]
    if (loc && !loc.weather && !loc.loading) {
      loc.loading = true
      this._refreshLocation(state.activeWeatherIndex)
    }
    notify()
  },

  _startWeatherTimer() {
    this._stopWeatherTimer()
    state._weatherRefreshTimer = setInterval(() => {
      for (let i = 0; i < state.weatherLocations.length; i++) {
        this._refreshLocation(i)
      }
    }, 30 * 60 * 1000)
  },

  _stopWeatherTimer() {
    if (state._weatherRefreshTimer) {
      clearInterval(state._weatherRefreshTimer)
      state._weatherRefreshTimer = null
    }
  },

  _refreshMissingWeather() {
    for (let i = 0; i < state.weatherLocations.length; i++) {
      const loc = state.weatherLocations[i]
      if (loc && !loc.weather && !loc.loading) {
        this._refreshLocation(i)
      }
    }
  },
  get latitude() { return state.latitude },
  get longitude() { return state.longitude },

  getEntity(entityId) {
    const found = state.entities.find((e) => e.entity_id === entityId)
    if (found) return found
    if (entityId === demoThermostatId) {
      return this.getEntitiesByDomain('climate').find((entity) => entity.entity_id === entityId) || null
    }
    return null
  },

  getEntitiesByDomain(domain) {
    const entities = state.entities.filter((e) => e.entity_id.startsWith(domain + '.') && !isExcluded(e.entity_id))
    if (domain !== 'climate' || entities.length) return entities
    const fahrenheit = ['°F', 'F'].includes(state.temperatureUnit)
    return [{
      entity_id: demoThermostatId,
      isDemo: true,
      state: state.demoMode,
      attributes: {
        friendly_name: 'Demo Thermostat',
        current_temperature: fahrenheit ? 70 : 21,
        temperature: state.demoTarget ?? (fahrenheit ? 72 : 22),
        min_temp: fahrenheit ? 50 : 10,
        max_temp: fahrenheit ? 90 : 32,
        target_temp_step: fahrenheit ? 1 : 0.5,
        hvac_modes: ['off', 'auto'],
      },
    }]
  },

  getEntityArea(entityId) {
    return state.entityAreaMap?.[entityId] || null
  },

  updateEntity(entityId, newState) {
    state.lastDeviceUpdate = Date.now()
    const idx = state.entities.findIndex((e) => e.entity_id === entityId)
    if (!newState) {
      if (idx !== -1) state.entities.splice(idx, 1)
    } else if (idx !== -1) {
      state.entities[idx] = newState
    } else {
      state.entities.push(newState)
    }
    notify()
  },

  setView(view) {
    state.currentView = view
    notify()
  },

  navigate(view) {
    state.currentView = view
    state.sidebarOpen = false
    notify()
  },

  selectClimate(entityId) {
    state.selectedClimateId = entityId
    notify()
  },

  toggleSidebar() {
    state.sidebarOpen = !state.sidebarOpen
    notify()
  },

  closeSidebar() {
    state.sidebarOpen = false
    notify()
  },

  openConnectionDialog() {
    state.error = null
    state.showConnectionDialog = true
    notify()
  },

  closeConnectionDialog() {
    state.showConnectionDialog = false
    notify()
  },

  // action: optional { label, run } shown as a button in the toast, for example Undo.
  showToast(message, duration, action = null) {
    state.toast = message
    state.toastAction = action
    clearTimeout(state._toastTimer)
    state._toastTimer = setTimeout(() => this.dismissToast(), duration || 4000)
    notify()
  },

  dismissToast() {
    clearTimeout(state._toastTimer)
    state.toast = null
    state.toastAction = null
    notify()
  },

  async connect(url, token) {
    if (state.connecting) return
    state.connecting = true
    state.error = null
    state.connectionUrl = url
    let client
    notify()
    try {
      client = new HAClient(url, token, {
        onStates: (entities) => {
          if (state.client !== client) return
          state.entities = entities
          state.lastDeviceUpdate = Date.now()
          notify()
        },
        onStateChange: ({ entity_id, new_state } = {}) => {
          if (state.client === client && entity_id) store.updateEntity(entity_id, new_state)
        },
        onStatus: (online) => {
          if (state.client !== client) return
          state.online = online
          notify()
        },
      })
      state.client?.disconnect()
      state.client = client
      await client.connect()
      const config = await client.getConfig()
      state.timeZone = config?.time_zone || undefined
      state.latitude = config?.latitude ?? null
      state.longitude = config?.longitude ?? null
      const temperatureUnit = config?.unit_system?.temperature || '°C'
      if (state.temperatureUnit !== temperatureUnit) {
        state.demoTarget = null
        state.demoSchedule = []
      }
      state.temperatureUnit = temperatureUnit
      state.connected = true
      state.showConnectionDialog = false
      saveUrl(client.baseUrl)

      if (state.latitude != null && state.longitude != null) {
        store.addWeatherLocation(state.latitude, state.longitude, t('app.home'), true, true)
      }
      store._refreshMissingWeather()
      store._startWeatherTimer()

      Promise.all([client.getAreaRegistry(), client.getEntityRegistry()]).then(([areas, entities]) => {
        if (state.client !== client) return
        const names = new Map(areas.map((area) => [area.area_id, area.name]))
        state.entityAreaMap = Object.fromEntries(entities.filter((entity) => entity.area_id)
          .map((entity) => [entity.entity_id, names.get(entity.area_id) || entity.area_id]))
        notify()
      }).catch(() => {})
    } catch (error) {
      client?.disconnect()
      if (state.client === client) state.client = null
      state.entities = []
      state.connected = false
      state.error = error.message
    } finally {
      state.connecting = false
      notify()
    }
  },

  // Keeps the home place first, and `active` (a place) as the one shown on the weather page.
  _arrangePlaces(active) {
    state.weatherLocations = homeFirst(state.weatherLocations)
    state.activeWeatherIndex = Math.max(0, state.weatherLocations.indexOf(active))
  },

  // isHome is used for Home Assistant's own position. It becomes the home place only when there is none
  // yet: a home place chosen in Settings stays, and no second one is added.
  addWeatherLocation(lat, lon, name, silent, isHome) {
    if (!Number.isFinite(lat) || Math.abs(lat) > 90 || !Number.isFinite(lon) || Math.abs(lon) > 180) return
    const hasHome = state.weatherLocations.some((l) => l.isHome)
    const existing = state.weatherLocations.find((l) => Math.abs(l.lat - lat) < 0.01 && Math.abs(l.lon - lon) < 0.01)
    if (existing) {
      if (isHome && !hasHome) {
        existing.isHome = true
        saveSettings()
      }
      const otherHome = isHome && hasHome && !existing.isHome
      this._arrangePlaces(otherHome ? this.activeWeatherLocation : existing)
      if (!existing.weather && !existing.loading) {
        existing.loading = true
        this._refreshLocation(state.weatherLocations.indexOf(existing))
      }
      if (!silent) notify()
      return
    }
    if (isHome && hasHome) return
    const loc = { lat, lon, name, weather: null, error: null, loading: true, isHome: !!isHome }
    const active = silent ? this.activeWeatherLocation : loc
    state.weatherLocations.push(loc)
    this._arrangePlaces(active ?? loc)
    saveSettings()
    if (!silent) notify()
    this._refreshLocation(state.weatherLocations.indexOf(loc))
  },

  removeWeatherLocation(index) {
    const loc = state.weatherLocations[index]
    if (!loc || loc.isHome) return
    if (state.weatherLocations.length <= 1) return
    state.weatherLocations.splice(index, 1)
    if (state.activeWeatherIndex >= state.weatherLocations.length) {
      state.activeWeatherIndex = state.weatherLocations.length - 1
    }
    saveSettings()
    notify()
  },

  // Puts back a place removed with removeWeatherLocation, at its old position and with its forecast.
  restoreWeatherLocation(loc, index) {
    if (!loc || state.weatherLocations.some((l) => Math.abs(l.lat - loc.lat) < 0.01 && Math.abs(l.lon - loc.lon) < 0.01)) return
    const active = this.activeWeatherLocation
    state.weatherLocations.splice(Math.min(Math.max(0, index), state.weatherLocations.length), 0, loc)
    this._arrangePlaces(active ?? loc)
    saveSettings()
    notify()
  },

  // Swaps a place with its neighbour.
  moveWeatherLocation(index, direction) {
    this.moveWeatherLocationTo(index, index + direction)
  },

  // Moves a place to another position; the home place stays first. The place shown on the weather page stays shown.
  moveWeatherLocationTo(from, to) {
    const locs = state.weatherLocations
    const loc = locs[from]
    if (!loc || !locs[to] || from === to || loc.isHome || locs[to].isHome) return
    const active = this.activeWeatherLocation
    locs.splice(from, 1)
    locs.splice(to, 0, loc)
    this._arrangePlaces(active)
    saveSettings()
    notify()
  },

  // Makes a place the only home place and moves it to the top.
  setHomeLocation(index) {
    const loc = state.weatherLocations[index]
    if (!loc || loc.isHome) return
    const active = this.activeWeatherLocation
    for (const l of state.weatherLocations) l.isHome = false
    loc.isHome = true
    this._arrangePlaces(active)
    saveSettings()
    notify()
  },

  _refreshLocation(index) {
    const loc = state.weatherLocations[index]
    if (!loc) return
    loc.loading = true
    notify()
    fetchYrWeather(loc.lat, loc.lon).then((result) => {
      loc.weather = result.data
      loc.error = null
      loc.loading = false
      notify()
    }).catch((err) => {
      loc.error = err.message
      loc.loading = false
      notify()
    })
  },

  refreshYrWeather() {
    for (let i = 0; i < state.weatherLocations.length; i++) {
      this._refreshLocation(i)
    }
  },

  refreshActiveWeather() {
    const loc = state.weatherLocations[state.activeWeatherIndex]
    if (loc?.loading) return
    this._refreshLocation(state.activeWeatherIndex)
  },

  setRooms(rooms) {
    state.rooms = rooms
    saveSettings()
    notify()
  },

  setExcludedEntities(patterns) {
    state.excludedEntities = validateSettings({ excludedEntities: patterns }).excludedEntities
    refreshExcluded()
    saveSettings()
    notify()
  },

  // The sensor whose temperature the Home page shows on the HVAC card; null picks the first thermostat.
  setIndoorSensor(entityId) {
    state.indoorSensor = validateSettings({ indoorSensor: entityId || null }).indoorSensor
    saveSettings()
    notify()
  },

  setWallPanel(wallPanel) {
    state.wallPanel = validateSettings({ wallPanel }).wallPanel
    saveSettings()
    notify()
  },

  exportSettings() {
    return JSON.stringify(settingsData(), null, 2)
  },

  // Runs scripts/ha/hapanel_update.py on Home Assistant through shell_command.hapanel_<action>.
  // The script always prints one JSON object: { ok, ... } or { ok: false, error }.
  async runUpdateCommand(action) {
    if (!state.client?.connected) throw new Error(t('app.command_offline'))
    let result
    try {
      result = await state.client.callService('shell_command', `hapanel_${action}`, {}, undefined, { returnResponse: true })
    } catch (err) {
      if (/not found/i.test(err.message)) throw Object.assign(new Error(t('update.not_configured')), { code: 'not_configured' })
      throw err
    }
    const { stdout = '', stderr = '' } = result?.response || {}
    let answer
    try {
      answer = JSON.parse(stdout.trim().split('\n').at(-1))
    } catch {
      throw new Error(stderr.trim() || t('update.bad_answer'))
    }
    if (!answer?.ok) throw new Error(answer?.error || t('update.bad_answer'))
    return answer
  },

  checkForUpdate() {
    return this.runUpdateCommand('check')
  },

  installUpdate() {
    return this.runUpdateCommand('update')
  },

  async exportToServer() {
    if (!state.client) throw new Error(t('settings.not_connected'))
    await state.client.request({ type: 'frontend/set_user_data', key: 'hapanel_settings', value: settingsData() })
  },

  async importFromServer() {
    if (!state.client) throw new Error(t('settings.not_connected'))
    const result = await state.client.request({ type: 'frontend/get_user_data', key: 'hapanel_settings' })
    if (result?.value == null) throw new Error(t('settings.no_server_settings'))
    this.applySettings(result.value)
  },

  importSettings(json) {
    try {
      this.applySettings(JSON.parse(json))
      return true
    } catch {
      return false
    }
  },

  applySettings(data) {
    const settings = validateSettings(data)
    localStorage.removeItem('hapanel_weather_locations')
    Object.assign(state, settings)
    refreshExcluded()
    state.activeWeatherIndex = Math.min(state.activeWeatherIndex, Math.max(0, state.weatherLocations.length - 1))
    window.__language__ = state.language
    saveSettings()
    this._refreshMissingWeather()
    notify()
  },

  getSchedule(entityId) {
    if (this.getEntity(entityId)?.isDemo) {
      return { points: state.demoSchedule, revision: JSON.stringify(state.demoSchedule) }
    }
    if (!state.client?.connected) throw new Error('Home Assistant is disconnected')
    return state.client.getSchedule(entityId)
  },

  saveSchedule(entityId, points, previous) {
    const entity = this.getEntity(entityId)
    if (!entity) throw new Error('Schedule device no longer exists')
    if (entity.isDemo) {
      if (JSON.stringify(state.demoSchedule) !== previous) throw new Error('The demo schedule changed. Reload it before saving.')
      state.demoSchedule = validatePoints(entityId, points)
      return this.getSchedule(entityId)
    }
    if (!state.client?.connected) throw new Error('Home Assistant is disconnected')
    const attributes = entity.attributes || {}
    const dimmable = attributes.supported_color_modes?.some((mode) => mode !== 'onoff') || attributes.brightness != null
    return state.client.saveSchedule(entityId, points, previous, dimmable)
  },

  disconnect() {
    store._stopWeatherTimer()
    if (state.client) {
      state.client.disconnect()
      state.client = null
    }
    state.connected = false
    state.entities = []
    state.online = false
    state.lastDeviceUpdate = null
    state.timeZone = undefined
    state.entityAreaMap = null
    state.selectedClimateId = null
    notify()
  },

  async callService(domain, service, data, entityId) {
    if (entityId === demoThermostatId && !state.entities.some((entity) => entity.entity_id === entityId)) {
      if (!this.getEntity(entityId)?.isDemo) return
      if (service === 'set_temperature') state.demoTarget = data.temperature
      if (service === 'set_hvac_mode') state.demoMode = data.hvac_mode
      notify()
      return
    }
    if (!state.online) {
      this.showToast(t('app.command_offline'), 5000)
      return
    }
    try {
      await state.client.callService(domain, service, data, { entity_id: entityId })
    } catch (err) {
      this.showToast(state.online ? t('app.command_failed', { error: err.message }) : t('app.command_offline'), 5000)
    }
  },

  toggleEntity(entityId) {
    const entity = store.getEntity(entityId)
    if (!entity) return
    const domain = entityId.split('.')[0]
    if (entity.state === 'on') {
      store.callService(domain, 'turn_off', {}, entityId)
    } else {
      store.callService(domain, 'turn_on', {}, entityId)
    }
  },
}

store._refreshMissingWeather()
