import { beginBrowserLogin } from '../api/browser-session.js'
import { escapeHtml } from '../html.js'
import { store, onChange } from '../store.js'
import { t, locale } from '../i18n.js'
import { LocationPicker } from './overview.js'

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

function segment(setting, options) {
  return `<div class="settings-segment">
    ${options.map(([value, label]) => `
      <button class="settings-btn${store[setting] === value ? ' active' : ''}" type="button" data-setting="${setting}" data-value="${value}">${label}</button>
    `).join('')}
  </div>`
}

function generalSection() {
  return `
    <div class="settings-group">
      <h3>${t('settings.language')}</h3>
      ${segment('language', [['english', t('settings.english')], ['norwegian', t('settings.norwegian')]])}
    </div>
    <div class="settings-group">
      <h3>${t('settings.units')}</h3>
      ${segment('units', [['metric', t('settings.metric')], ['imperial', t('settings.imperial')]])}
    </div>
  `
}

function wallSection() {
  const wall = store.wallPanel
  const time = (name, value) => `<input name="${name}" class="time-24" type="text" inputmode="numeric" pattern="([01]?[0-9]|2[0-3]):[0-5][0-9]" maxlength="5" placeholder="tt:mm" required value="${escapeHtml(value)}">`
  return `
    <form class="wall-settings">
      <label><input name="nightDimming" type="checkbox"${wall.nightDimming ? ' checked' : ''}> ${t('wall.night_dimming')}</label>
      <div class="wall-settings-times">
        <label>${t('wall.from')} ${time('nightStart', wall.nightStart)}</label>
        <label>${t('wall.until')} ${time('nightEnd', wall.nightEnd)}</label>
      </div>
      <label>${t('wall.return_home')} <input name="homeAfter" type="number" min="0" max="180" step="1" value="${wall.homeAfter}" required></label>
      <button type="submit" class="settings-action-btn settings-save" hidden>${t('wall.save')}</button>
    </form>
  `
}

function weatherSection() {
  const locs = store.weatherLocations
  return `
    ${locs.length === 0 ? `<p class="settings-note">${t('weather.no_locations')}</p>` : `
      <div class="loc-list">
        ${locs.map((loc, i) => `
          <div class="loc-list-item${loc.isHome ? ' loc-home' : ''}">
            <span class="loc-list-name">${escapeHtml(loc.name)}${loc.isHome ? ` <span class="loc-home-badge">${t('settings.home_badge')}</span>` : ''}</span>
            <span class="loc-list-coords">${loc.lat.toFixed(2)}, ${loc.lon.toFixed(2)}</span>
            ${loc.isHome ? '' : `
              <button class="loc-delete-btn" type="button" data-index="${i}" aria-label="${t('weather.delete_location')} ${escapeHtml(loc.name)}"><span class="material-symbols-rounded">delete</span></button>
            `}
          </div>
        `).join('')}
      </div>
    `}
    <div class="settings-actions">
      <button class="settings-action-btn" type="button" id="add-place-btn">${t('settings.add_place')}</button>
    </div>
  `
}

function roomsSection() {
  const rooms = store.rooms
  return `
    ${rooms.length === 0 ? `<p class="settings-note">${t('settings.no_rooms')}</p>` : `
      <div class="loc-list">
        ${rooms.map((room, i) => {
          const count = Object.keys(room.entityIds).length
          return `
            <div class="loc-list-item room-item">
              <span class="loc-list-name">${escapeHtml(room.name)}</span>
              <span class="loc-list-coords">${count === 1 ? t('settings.one_device') : t('settings.devices', { count })}</span>
              <button class="loc-delete-btn" type="button" data-room-index="${i}" aria-label="${escapeHtml(t('settings.delete_room', { name: room.name }))}"><span class="material-symbols-rounded">delete</span></button>
            </div>
          `
        }).join('')}
      </div>
    `}
    <p class="settings-note">${t('settings.rooms_hint')}</p>
  `
}

function connectionSection() {
  return `
    <dl class="settings-facts">
      <dt>${t('settings.server')}</dt><dd class="conn-server">${escapeHtml(store.connectionUrl || '—')}</dd>
      <dt>${t('settings.status')}</dt><dd class="conn-status"></dd>
      <dt>${t('settings.last_update')}</dt><dd class="conn-last"></dd>
    </dl>
    <div class="settings-actions">
      <button class="settings-action-btn" type="button" id="ha-browser-login">${t('connection.browser_login')}</button>
      <button class="settings-action-btn" type="button" id="disconnect-btn">${t('app.disconnect')}</button>
    </div>
  `
}

function backupSection() {
  return `
    <p class="settings-note">${t('settings.backup_hint')}</p>
    <div class="settings-group">
      <h3>${t('settings.file')}</h3>
      <div class="settings-actions">
        <button class="settings-action-btn" type="button" id="export-btn">${t('settings.export_file')}</button>
        <button class="settings-action-btn" type="button" id="import-btn">${t('settings.import_file')}</button>
      </div>
      <input type="file" id="import-file" accept=".json" hidden>
    </div>
    <div class="settings-group">
      <h3>${t('settings.home_assistant')}</h3>
      <div class="settings-actions">
        <button class="settings-action-btn" type="button" id="export-server-btn">${t('settings.export_server')}</button>
        <button class="settings-action-btn" type="button" id="import-server-btn">${t('settings.import_server')}</button>
      </div>
    </div>
    <div id="server-msg" class="settings-message" role="status"></div>
  `
}

function aboutSection() {
  return `
    <dl class="settings-facts">
      <dt>${t('settings.version')}</dt><dd>${t('update.version', { version: appRelease(), build: appBuild() })}</dd>
    </dl>
    <div class="settings-actions">
      <button class="settings-action-btn" type="button" id="update-check-btn">${t('update.check')}</button>
      <button class="settings-action-btn" type="button" id="update-install-btn" hidden></button>
      <button class="settings-action-btn" type="button" id="refresh-btn">${t('settings.reload_app')}</button>
    </div>
    <div id="update-msg" class="settings-message" role="status"></div>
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
  let busy = false // an update is being installed
  let lastData = ''

  // What the open section shows from the store; the page re-renders when it changes.
  function sectionData() {
    if (_section === 'weather') return JSON.stringify(store.weatherLocations.map(({ name, lat, lon, isHome }) => [name, lat, lon, isHome]))
    if (_section === 'rooms') return JSON.stringify(store.rooms.map((room) => [room.name, Object.keys(room.entityIds).length]))
    if (_section === 'connection') return store.connectionUrl
    return ''
  }

  function render() {
    lastData = sectionData()
    wallChanged = false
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

    if (_section === 'wall') setupWall()
    if (_section === 'weather') setupWeather()
    if (_section === 'rooms') setupRooms()
    if (_section === 'connection') setupConnection()
    if (_section === 'backup') setupBackup()
    if (_section === 'about') setupUpdate()
  }

  function setupWall() {
    const wall = store.wallPanel
    const form = el.querySelector('.wall-settings')
    const nightToggle = form.elements.nightDimming
    const save = form.querySelector('.settings-save')
    function syncNightFields() {
      form.elements.nightStart.disabled = !nightToggle.checked
      form.elements.nightEnd.disabled = !nightToggle.checked
    }
    syncNightFields()
    nightToggle.addEventListener('change', syncNightFields)
    form.addEventListener('input', () => {
      wallChanged = true
      save.hidden = false
    })
    form.addEventListener('submit', (event) => {
      event.preventDefault()
      store.setWallPanel({
        nightDimming: nightToggle.checked,
        nightStart: padTime(form.elements.nightStart.value) || wall.nightStart,
        nightEnd: padTime(form.elements.nightEnd.value) || wall.nightEnd,
        homeAfter: form.elements.homeAfter.valueAsNumber,
      })
      wallChanged = false
      save.hidden = true
      store.showToast(t('wall.saved'))
    })
  }

  function setupWeather() {
    el.querySelector('#add-place-btn').addEventListener('click', () => {
      document.getElementById('app-root')?.appendChild(LocationPicker())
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

  function setupRooms() {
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
    el.querySelector('.conn-last').textContent = store.lastDeviceUpdate
      ? new Date(store.lastDeviceUpdate).toLocaleString(locale(), { dateStyle: 'short', timeStyle: 'medium' })
      : t('settings.never')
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
          show(t('update.latest', { version: answer.installed || answer.latest }), 'ok')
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

  const unsub = onChange(() => {
    if (_section === 'connection') updateConnection()
    if (sectionData() !== lastData) render()
  })

  render()
  el._canAutoReturn = () => !wallChanged && !busy
  el._cleanup = () => unsub()
  return el
}
