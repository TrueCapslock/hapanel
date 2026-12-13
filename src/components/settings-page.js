import { beginBrowserLogin } from '../api/browser-session.js'
import { escapeHtml } from '../html.js'
import { store, onChange } from '../store.js'
import { t, locale } from '../i18n.js'
import { LocationPicker } from './overview.js'
import { sortable } from './sortable.js'
import { indoorSensors } from './home-page.js'

// The open section is remembered while the panel runs, so returning to Settings shows the same section.
let _section = 'general'

const SECTIONS = [
  { id: 'general', icon: 'tune' },
  { id: 'wall', icon: 'tablet' },
  { id: 'weather', icon: 'partly_cloudy_day' },
  { id: 'rooms', icon: 'floor_lamp' },
  { id: 'connection', icon: 'lan' },
  { id: 'backup', icon: 'save' },
  { id: 'about', icon: 'info' },
]

function appRelease() {
  return typeof __APP_RELEASE__ !== 'undefined' ? __APP_RELEASE__ : 'dev'
}

function appBuild() {
  return typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : 'dev'
}

function padTime(value) {
  return value.trim().padStart(5, '0')
}

// The choices for returning to Home; a saved value that is not one of them is shown as well.
const HOME_AFTER = [0, 1, 5, 10, 30]

// One line in a settings card: a title with an optional explanation, and the control on the right.
function row(title, hint, control) {
  return `<div class="settings-row">
    <div class="settings-row-text">
      <span class="settings-row-title">${title}</span>
      ${hint ? `<span class="settings-row-hint">${hint}</span>` : ''}
    </div>
    ${control}
  </div>`
}

function segment(setting, options) {
  return `<div class="settings-segment">
    ${options.map(([value, label]) => `
      <button class="settings-btn${store[setting] === value ? ' active' : ''}" type="button" data-setting="${setting}" data-value="${value}" aria-pressed="${store[setting] === value}">${label}</button>
    `).join('')}
  </div>`
}

function intro(key) {
  return `<p class="settings-intro">${t(key)}</p>`
}

function generalSection() {
  return `
    ${intro('settings.general_intro')}
    <div class="settings-card">
      ${row(t('settings.language'), t('settings.language_hint'), segment('language', [['english', t('settings.english')], ['norwegian', t('settings.norwegian')]]))}
      ${row(t('settings.units'), t('settings.units_hint'), segment('units', [['metric', t('settings.metric')], ['imperial', t('settings.imperial')]]))}
    </div>
    <h3>${t('settings.home_page')}</h3>
    <div class="settings-card">
      ${row(`<label for="indoor-sensor">${t('settings.indoor')}</label>`, t('settings.indoor_hint'), indoorSelect())}
    </div>
  `
}

// The sensor for the indoor temperature on the Home page. A saved sensor that is gone is still listed.
function indoorSelect() {
  const chosen = store.indoorSensor
  const sensors = indoorSensors().map((entity) => [entity.entity_id, entity.attributes?.friendly_name || entity.entity_id])
  if (chosen && !sensors.some(([id]) => id === chosen)) sensors.push([chosen, t('blueprint.missing', { id: chosen })])
  return `<select id="indoor-sensor" class="settings-select">
    <option value="">${t('settings.indoor_auto')}</option>
    ${sensors.map(([id, name]) => `<option value="${escapeHtml(id)}">${escapeHtml(name)}</option>`).join('')}
  </select>`
}

function wallSection() {
  const wall = store.wallPanel
  const time = (name, label, value) => `
    <label class="settings-time">
      <span>${label}</span>
      <input name="${name}" class="time-24" type="text" inputmode="numeric" pattern="([01]?[0-9]|2[0-3]):[0-5][0-9]" maxlength="5" placeholder="tt:mm" required value="${escapeHtml(value)}">
    </label>`
  const choices = [...new Set([...HOME_AFTER, wall.homeAfter])].sort((a, b) => a - b)
  const homeAfter = `<div class="settings-segment">
    ${choices.map((minutes) => `
      <button class="settings-btn${wall.homeAfter === minutes ? ' active' : ''}" type="button" data-home-after="${minutes}" aria-pressed="${wall.homeAfter === minutes}">${minutes === 0 ? t('wall.never') : t('wall.minutes', { count: minutes })}</button>
    `).join('')}
  </div>`
  const toggle = `<button class="settings-switch" type="button" name="nightDimming" role="switch" aria-checked="${wall.nightDimming}" aria-label="${t('wall.dim_title')}"><span></span></button>`
  const times = `<div class="settings-times">${time('nightStart', t('wall.from'), wall.nightStart)}<span aria-hidden="true">–</span>${time('nightEnd', t('wall.until'), wall.nightEnd)}</div>`
  return `
    ${intro('settings.wall_intro')}
    <form class="wall-settings" novalidate>
      <h3>${t('wall.night_dimming')}</h3>
      <div class="settings-card">
        ${row(t('wall.dim_title'), t('wall.dim_hint'), toggle)}
        ${row(t('wall.period'), t('wall.period_hint'), times)}
      </div>
      <p class="field-error wall-time-error" role="alert" hidden>${t('wall.invalid_time')}</p>
      <h3>${t('wall.return_title')}</h3>
      <div class="settings-card">
        ${row(t('wall.after_idle'), '', homeAfter)}
      </div>
    </form>
  `
}

// 59.92, 10.66 → "59,92° N, 10,66° Ø" in Norwegian.
function coordinates(lat, lon) {
  const number = (value) => Math.abs(value).toLocaleString(locale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  return `${number(lat)}° ${t(lat < 0 ? 'settings.south' : 'settings.north')}, ${number(lon)}° ${t(lon < 0 ? 'settings.west' : 'settings.east')}`
}

function weatherSection() {
  const locs = store.weatherLocations
  return `
    ${intro('settings.weather_intro')}
    ${locs.length === 0 ? `<p class="settings-note">${t('weather.no_locations')}</p>` : `
      <div class="settings-card loc-list">
        ${locs.map((loc, i) => `
          <div class="settings-row loc-list-item${loc.isHome ? ' loc-home' : ''}">
            ${loc.isHome ? '<span class="drag-handle-space" aria-hidden="true"></span>' : '<span class="drag-handle" aria-hidden="true"><span class="material-symbols-rounded">drag_indicator</span></span>'}
            <div class="settings-row-text">
              <span class="settings-row-title loc-list-name">${escapeHtml(loc.name)}${loc.isHome ? ` <span class="loc-home-badge">${t('settings.home_badge')}</span>` : ''}</span>
              <span class="settings-row-hint loc-list-coords">${coordinates(loc.lat, loc.lon)}</span>
            </div>
            ${loc.isHome ? '' : `
              <div class="settings-row-actions">
                <button class="settings-icon-btn loc-home-btn" type="button" data-home-index="${i}" aria-label="${escapeHtml(t('settings.make_home', { name: loc.name }))}" title="${escapeHtml(t('settings.make_home', { name: loc.name }))}"><span class="material-symbols-rounded" aria-hidden="true">home</span></button>
                <button class="settings-icon-btn loc-delete-btn" type="button" data-index="${i}" aria-label="${t('weather.delete_location')} ${escapeHtml(loc.name)}"><span class="material-symbols-rounded" aria-hidden="true">delete</span></button>
                <button class="settings-icon-btn" type="button" data-place-move="-1" data-index="${i}"${i === 0 || locs[i - 1].isHome ? ' disabled' : ''} aria-label="${escapeHtml(t('settings.move_up', { name: loc.name }))}"><span class="material-symbols-rounded" aria-hidden="true">arrow_upward</span></button>
                <button class="settings-icon-btn" type="button" data-place-move="1" data-index="${i}"${i === locs.length - 1 ? ' disabled' : ''} aria-label="${escapeHtml(t('settings.move_down', { name: loc.name }))}"><span class="material-symbols-rounded" aria-hidden="true">arrow_downward</span></button>
              </div>
            `}
          </div>
        `).join('')}
      </div>
    `}
    <div class="settings-actions">
      <button class="settings-action-btn primary" type="button" id="add-place-btn"><span class="material-symbols-rounded" aria-hidden="true">add</span>${t('settings.add_place')}</button>
    </div>
  `
}

function deviceCount(count) {
  if (count === 0) return t('settings.no_devices')
  return count === 1 ? t('settings.one_device') : t('settings.devices', { count })
}

function roomsSection() {
  const rooms = store.rooms
  return `
    ${intro('settings.rooms_intro')}
    ${rooms.length === 0 ? `<p class="settings-note">${t('settings.no_rooms')}</p>` : `
      <div class="settings-card loc-list">
        ${rooms.map((room, i) => `
          <div class="settings-row loc-list-item room-item">
            <span class="drag-handle" aria-hidden="true"><span class="material-symbols-rounded">drag_indicator</span></span>
            <div class="settings-row-text">
              <span class="settings-row-title loc-list-name">${escapeHtml(room.name)}</span>
              <span class="settings-row-hint loc-list-coords">${deviceCount(Object.values(room.entityIds).filter((entry) => !entry.hidden).length)}</span>
            </div>
            <div class="room-order">
              <button class="settings-icon-btn room-move-btn" type="button" data-room-move="-1" data-index="${i}"${i === 0 ? ' disabled' : ''} aria-label="${escapeHtml(t('settings.move_up', { name: room.name }))}"><span class="material-symbols-rounded" aria-hidden="true">arrow_upward</span></button>
              <button class="settings-icon-btn room-move-btn" type="button" data-room-move="1" data-index="${i}"${i === rooms.length - 1 ? ' disabled' : ''} aria-label="${escapeHtml(t('settings.move_down', { name: room.name }))}"><span class="material-symbols-rounded" aria-hidden="true">arrow_downward</span></button>
              <button class="settings-icon-btn loc-delete-btn" type="button" data-room-index="${i}" aria-label="${escapeHtml(t('settings.delete_room', { name: room.name }))}"><span class="material-symbols-rounded" aria-hidden="true">delete</span></button>
            </div>
          </div>
        `).join('')}
      </div>
    `}
    <p class="settings-note">${t('settings.rooms_hint')}</p>
    <h3>${t('settings.excluded')}</h3>
    <div class="settings-card settings-excluded">
      <label class="settings-row-text" for="excluded-entities">
        <span class="settings-row-hint">${t('settings.excluded_hint')}</span>
      </label>
      <textarea id="excluded-entities" rows="4" spellcheck="false" autocapitalize="off" autocomplete="off">${escapeHtml(store.excludedEntities.join('\n'))}</textarea>
      <span class="settings-row-hint excluded-count" role="status"></span>
    </div>
  `
}

function connectionSection() {
  return `
    ${intro('settings.connection_intro')}
    <div class="settings-card">
      <div class="settings-row settings-status">
        <span class="settings-status-dot" aria-hidden="true"></span>
        <div class="settings-row-text">
          <span class="settings-status-title conn-status"></span>
          <span class="settings-row-hint conn-last"></span>
        </div>
      </div>
      ${row(t('settings.server'), '', `<span class="settings-value conn-server">${escapeHtml(store.connectionUrl || '—')}</span>`)}
    </div>
    <div class="settings-actions">
      <button class="settings-action-btn" type="button" id="ha-browser-login">${t('connection.browser_login')}</button>
      <button class="settings-action-btn danger" type="button" id="disconnect-btn">${t('settings.disconnect')}</button>
    </div>
  `
}

function backupSection() {
  const box = (title, hint, buttons) => `
    <div class="settings-card settings-box">
      <h3>${title}</h3>
      <p class="settings-row-hint">${hint}</p>
      <div class="settings-box-actions">${buttons}</div>
    </div>`
  return `
    ${intro('settings.backup_intro')}
    <div class="settings-boxes">
      ${box(t('settings.file'), t('settings.file_hint'), `
        <button class="settings-action-btn primary" type="button" id="export-btn">${t('settings.export_file')}</button>
        <button class="settings-action-btn" type="button" id="import-btn">${t('settings.import_file')}</button>
        <input type="file" id="import-file" accept=".json" hidden>`)}
      ${box(t('settings.home_assistant'), t('settings.server_hint'), `
        <button class="settings-action-btn primary" type="button" id="export-server-btn">${t('settings.export_server')}</button>
        <button class="settings-action-btn" type="button" id="import-server-btn">${t('settings.import_server')}</button>`)}
    </div>
    <p class="settings-warning">${t('settings.backup_warning')}</p>
    <div id="server-msg" class="settings-message" role="status"></div>
  `
}

function aboutSection() {
  return `
    ${intro('settings.about_intro')}
    <div class="settings-card">
      <div class="settings-row settings-version">
        <div class="settings-row-text">
          <span class="settings-version-name">${t('update.app', { version: appRelease() })}</span>
          <span class="settings-row-hint">${t('update.build', { build: appBuild() })}</span>
        </div>
        <div class="settings-actions">
          <button class="settings-action-btn" type="button" id="update-install-btn" hidden></button>
          <button class="settings-action-btn primary" type="button" id="update-check-btn">${t('update.check')}</button>
        </div>
      </div>
    </div>
    <div id="update-msg" class="settings-message" role="status"></div>
    <div class="settings-card">
      ${row(t('settings.reload_app'), t('settings.reload_hint'), `<button class="settings-action-btn" type="button" id="refresh-btn">${t('settings.reload')}</button>`)}
    </div>
  `
}

const RENDERERS = {
  general: generalSection, wall: wallSection, weather: weatherSection, rooms: roomsSection,
  connection: connectionSection, backup: backupSection, about: aboutSection,
}

export function SettingsPage({ reload = () => location.reload(), reloadDelay = 1500 } = {}) {
  const el = document.createElement('div')
  el.className = 'page settings-page'
  let wallChanged = false
  let excludedChanged = false // the hidden devices field is being edited
  let busy = false // an update is being installed
  let lastData = ''

  // What the open section shows from the store; the page re-renders when it changes.
  function sectionData() {
    if (_section === 'weather') return JSON.stringify(store.weatherLocations.map(({ name, lat, lon, isHome }) => [name, lat, lon, isHome]))
    if (_section === 'rooms') return JSON.stringify(store.rooms.map((room) => [room.name, Object.values(room.entityIds).filter((entry) => !entry.hidden).length]))
    if (_section === 'connection') return store.connectionUrl
    if (_section === 'general') return JSON.stringify([store.indoorSensor, indoorSensors().map((entity) => [entity.entity_id, entity.attributes?.friendly_name])])
    return ''
  }

  function render() {
    lastData = sectionData()
    wallChanged = false
    excludedChanged = false
    el.innerHTML = `
      <div class="settings-layout">
        <nav class="settings-nav" aria-label="${t('settings.sections')}">
          ${SECTIONS.map(({ id, icon }) => `
            <button class="settings-nav-item${id === _section ? ' active' : ''}" type="button" data-section="${id}"${id === _section ? ' aria-current="page"' : ''}>
              <span class="material-symbols-rounded" aria-hidden="true">${icon}</span>
              <span>${t(`settings.${id}`)}</span>
            </button>
          `).join('')}
        </nav>
        <section class="settings-content settings-${_section}">
          <h2>${t(`settings.${_section}`)}</h2>
          ${RENDERERS[_section]()}
        </section>
      </div>
    `

    el.querySelectorAll('[data-section]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (btn.dataset.section === _section || busy) return
        _section = btn.dataset.section
        render()
      })
    })

    el.querySelectorAll('[data-setting]').forEach((btn) => {
      btn.addEventListener('click', () => {
        store[btn.dataset.setting] = btn.dataset.value
        render()
      })
    })

    if (_section === 'general') setupGeneral()
    if (_section === 'wall') setupWall()
    if (_section === 'weather') setupWeather()
    if (_section === 'rooms') setupRooms()
    if (_section === 'connection') setupConnection()
    if (_section === 'backup') setupBackup()
    if (_section === 'about') setupUpdate()
  }

  // Each change is saved at once. A time is saved when it is valid and the field is left.
  function setupWall() {
    const form = el.querySelector('.wall-settings')
    const toggle = form.querySelector('.settings-switch')
    const timeError = form.querySelector('.wall-time-error')
    const times = [form.elements.nightStart, form.elements.nightEnd]
    const save = (changes) => store.setWallPanel({ ...store.wallPanel, ...changes })

    function syncNightFields() {
      const on = toggle.getAttribute('aria-checked') === 'true'
      for (const input of times) input.disabled = !on
    }
    syncNightFields()

    toggle.addEventListener('click', () => {
      const on = toggle.getAttribute('aria-checked') !== 'true'
      toggle.setAttribute('aria-checked', String(on))
      syncNightFields()
      save({ nightDimming: on })
    })

    for (const input of times) {
      input.addEventListener('input', () => { wallChanged = true })
      input.addEventListener('change', () => {
        const valid = input.checkValidity()
        input.setAttribute('aria-invalid', String(!valid))
        timeError.hidden = times.every((field) => field.checkValidity())
        if (!valid) return
        input.value = padTime(input.value)
        save({ [input.name]: input.value })
        wallChanged = !timeError.hidden
      })
    }

    form.querySelectorAll('[data-home-after]').forEach((btn) => {
      btn.addEventListener('click', () => {
        save({ homeAfter: parseInt(btn.dataset.homeAfter) })
        render()
      })
    })
    form.addEventListener('submit', (event) => event.preventDefault())
  }

  function setupWeather() {
    el.querySelector('#add-place-btn').addEventListener('click', () => {
      document.getElementById('app-root')?.appendChild(LocationPicker())
    })
    el.querySelectorAll('[data-place-move]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const index = parseInt(btn.dataset.index)
        const direction = parseInt(btn.dataset.placeMove)
        store.moveWeatherLocation(index, direction)
        render()
        // Keep the focus on the moved place, or on its other arrow when it reached the end of the list.
        const target = index + direction
        const same = el.querySelector(`[data-place-move="${direction}"][data-index="${target}"]`)
        const other = el.querySelector(`[data-place-move="${-direction}"][data-index="${target}"]`)
        ;(same && !same.disabled ? same : other)?.focus()
      })
    })
    const places = el.querySelector('.loc-list')
    if (places) {
      sortable(places, {
        rowSelector: '.loc-list-item',
        // The home place stays first.
        minIndex: () => (store.weatherLocations[0]?.isHome ? 1 : 0),
        onMove: (from, to) => {
          store.moveWeatherLocationTo(from, to)
          render()
        },
      })
    }
    el.querySelectorAll('[data-home-index]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const index = parseInt(btn.dataset.homeIndex)
        const loc = store.weatherLocations[index]
        store.setHomeLocation(index)
        store.showToast(t('settings.home_set', { name: loc.name }), 3000)
      })
    })
    el.querySelectorAll('.loc-delete-btn[data-index]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const index = parseInt(btn.dataset.index)
        const loc = store.weatherLocations[index]
        store.removeWeatherLocation(index)
        if (store.weatherLocations.includes(loc)) return
        store.showToast(t('settings.place_deleted', { name: loc.name }), 6000, {
          label: t('settings.undo'),
          run: () => store.restoreWeatherLocation(loc, index),
        })
      })
    })
  }

  function updateHiddenCount() {
    const count = el.querySelector('.excluded-count')
    if (count) count.textContent = t('settings.excluded_count', { count: store.hiddenEntityCount })
  }

  function setupRooms() {
    const excluded = el.querySelector('#excluded-entities')
    updateHiddenCount()
    excluded.addEventListener('input', () => { excludedChanged = true })
    // Saved when the field is left, so the lists on the other pages do not change while typing.
    excluded.addEventListener('change', () => {
      store.setExcludedEntities(excluded.value.split('\n'))
      excluded.value = store.excludedEntities.join('\n')
      excludedChanged = false
      updateHiddenCount()
      store.showToast(t('settings.excluded_saved'), 3000)
    })

    el.querySelectorAll('[data-room-move]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const index = parseInt(btn.dataset.index)
        const direction = parseInt(btn.dataset.roomMove)
        const target = index + direction
        const rooms = [...store.rooms]
        if (target < 0 || target >= rooms.length) return
        ;[rooms[index], rooms[target]] = [rooms[target], rooms[index]]
        store.setRooms(rooms)
        render()
        // Keep the focus on the moved room, or on its other arrow when it reached the end of the list.
        const same = el.querySelector(`[data-room-move="${direction}"][data-index="${target}"]`)
        const other = el.querySelector(`[data-room-move="${-direction}"][data-index="${target}"]`)
        ;(same && !same.disabled ? same : other)?.focus()
      })
    })

    const list = el.querySelector('.loc-list')
    if (list) {
      sortable(list, {
        rowSelector: '.room-item',
        onMove: (from, to) => {
          const rooms = [...store.rooms]
          rooms.splice(to, 0, ...rooms.splice(from, 1))
          store.setRooms(rooms)
          render()
        },
      })
    }

    el.querySelectorAll('[data-room-index]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const index = parseInt(btn.dataset.roomIndex)
        const rooms = [...store.rooms]
        const [removed] = rooms.splice(index, 1)
        store.setRooms(rooms)
        store.showToast(t('settings.room_deleted', { name: removed.name }), 6000, {
          label: t('settings.undo'),
          run: () => {
            const restored = [...store.rooms]
            restored.splice(Math.min(index, restored.length), 0, removed)
            store.setRooms(restored)
          },
        })
      })
    })
  }

  function updateConnection() {
    const status = el.querySelector('.conn-status')
    if (!status) return
    status.textContent = store.online ? t('settings.online') : t('settings.offline')
    status.classList.toggle('offline', !store.online)
    el.querySelector('.settings-status').classList.toggle('offline', !store.online)
    el.querySelector('.conn-last').textContent = store.lastDeviceUpdate
      ? t('settings.last_update', { time: new Date(store.lastDeviceUpdate).toLocaleString(locale(), { dateStyle: 'short', timeStyle: 'short' }) })
      : t('settings.never')
    // Logging in through Home Assistant is only useful when the panel is not connected.
    el.querySelector('#ha-browser-login').hidden = store.online
  }

  function setupConnection() {
    updateConnection()
    el.querySelector('#ha-browser-login').addEventListener('click', () => {
      try {
        beginBrowserLogin(store.connectionUrl)
      } catch (error) {
        store.showToast(error.message)
      }
    })
    el.querySelector('#disconnect-btn').addEventListener('click', () => {
      el.dispatchEvent(new CustomEvent('hapanel:disconnect', { bubbles: true }))
    })
  }

  function setupBackup() {
    const message = el.querySelector('#server-msg')
    function show(text, kind = '') {
      message.textContent = text
      message.className = `settings-message${kind ? ' ' + kind : ''}`
    }

    el.querySelector('#export-btn').addEventListener('click', () => {
      const blob = new Blob([store.exportSettings()], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = 'hapanel-settings.json'
      a.click()
      URL.revokeObjectURL(url)
    })

    const fileInput = el.querySelector('#import-file')
    el.querySelector('#import-btn').addEventListener('click', () => fileInput.click())
    fileInput.addEventListener('change', (event) => {
      const file = event.target.files?.[0]
      if (!file) return
      const reader = new FileReader()
      reader.onload = (ev) => {
        if (store.importSettings(ev.target.result)) {
          render()
          showAfterRender(t('settings.loaded_file'), 'ok')
        } else {
          show(t('settings.bad_file'), 'error')
        }
      }
      reader.readAsText(file)
      fileInput.value = ''
    })

    // After a successful import the page is redrawn (the language may have changed), so write into the new message.
    function showAfterRender(text, kind) {
      const fresh = el.querySelector('#server-msg')
      fresh.textContent = text
      fresh.className = `settings-message ${kind}`
    }

    el.querySelector('#export-server-btn').addEventListener('click', async () => {
      show(t('settings.saving'))
      try {
        await store.exportToServer()
        show(t('settings.saved_server'), 'ok')
      } catch (err) {
        show(err.message, 'error')
      }
    })

    el.querySelector('#import-server-btn').addEventListener('click', async () => {
      show(t('settings.loading'))
      try {
        await store.importFromServer()
        render()
        showAfterRender(t('settings.loaded_server'), 'ok')
      } catch (err) {
        show(err.message, 'error')
      }
    })
  }

  function setupUpdate() {
    const checkBtn = el.querySelector('#update-check-btn')
    const installBtn = el.querySelector('#update-install-btn')
    const message = el.querySelector('#update-msg')
    let latest = null

    function show(text, kind = '') {
      message.textContent = text
      message.className = `settings-message${kind ? ' ' + kind : ''}`
    }

    function fail(err) {
      show(err.code === 'not_configured' ? err.message : t('update.failed', { error: err.message }), 'error')
    }

    el.querySelector('#refresh-btn').addEventListener('click', () => reload())

    checkBtn.addEventListener('click', async () => {
      checkBtn.disabled = true
      installBtn.hidden = true
      show(t('update.checking'))
      try {
        const answer = await store.checkForUpdate()
        latest = answer.latest
        if (answer.available) {
          show(t('update.available', { version: answer.latest, installed: answer.installed || '?' }), 'ok')
          installBtn.textContent = t('update.install', { version: answer.latest })
          installBtn.hidden = false
        } else {
          const installed = answer.installed || answer.latest
          // The check reads the copy installed in Home Assistant; this page may still run an older one.
          const stale = installed !== appRelease() ? ' ' + t('update.running_other', { running: appRelease(), installed }) : ''
          show(t('update.latest', { version: installed }) + stale, stale ? '' : 'ok')
        }
      } catch (err) {
        fail(err)
      } finally {
        checkBtn.disabled = false
      }
    })

    installBtn.addEventListener('click', async () => {
      busy = true
      checkBtn.disabled = true
      installBtn.disabled = true
      show(t('update.installing', { version: latest }))
      try {
        const answer = await store.installUpdate()
        installBtn.hidden = true
        show(t('update.installed', { version: answer.installed }), 'ok')
        setTimeout(reload, reloadDelay)
      } catch (err) {
        busy = false
        fail(err)
        checkBtn.disabled = false
        installBtn.disabled = false
      }
    })
  }

  function setupGeneral() {
    const select = el.querySelector('#indoor-sensor')
    select.value = store.indoorSensor ?? ''
    select.addEventListener('change', () => store.setIndoorSensor(select.value))
  }

  const unsub = onChange(() => {
    if (_section === 'connection') updateConnection()
    if (_section === 'rooms') updateHiddenCount()
    if (sectionData() !== lastData) render()
  })

  render()
  el._canAutoReturn = () => !wallChanged && !excludedChanged && !busy
  el._cleanup = () => unsub()
  return el
}
