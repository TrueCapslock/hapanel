import { beginBrowserLogin } from '../api/browser-session.js'
import { escapeHtml } from '../html.js'
import { store } from '../store.js'
import { t } from '../i18n.js'

let _importError = null

function appRelease() {
  return typeof __APP_RELEASE__ !== 'undefined' ? __APP_RELEASE__ : 'dev'
}

function appBuild() {
  return typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : 'dev'
}

function renderWeatherLocations(locs) {
  if (locs.length === 0) {
    return `<p style="color:var(--muted);font-size:22px">${t('weather.no_locations')}</p>`
  }

  return `<div class="loc-list">
    ${locs.map((loc, i) => `
      <div class="loc-list-item${loc.isHome ? ' loc-home' : ''}">
        <span class="loc-list-name">${escapeHtml(loc.name)}${loc.isHome ? ' <span class="loc-home-badge">Home</span>' : ''}</span>
        <span class="loc-list-coords">${loc.lat.toFixed(2)}, ${loc.lon.toFixed(2)}</span>
        ${loc.isHome ? '' : `
          <button class="loc-delete-btn" type="button" data-index="${i}" aria-label="${t('weather.delete_location')} ${escapeHtml(loc.name)}"><span class="material-symbols-rounded">delete</span></button>
        `}
      </div>
    `).join('')}
  </div>`
}

function renderRooms(rooms) {
  if (rooms.length === 0) {
    return '<p style="color:var(--muted);font-size:22px">No rooms defined. Lights will be grouped by Home Assistant areas.</p>'
  }

  return `<div class="loc-list">
    ${rooms.map((room, i) => {
      const eids = Object.keys(room.entityIds)
      return `
        <div class="loc-list-item room-item">
          <span class="loc-list-name">${escapeHtml(room.name)}</span>
          <span class="loc-list-coords">${eids.length} entity(s)</span>
          <button class="loc-delete-btn" type="button" data-room-index="${i}" aria-label="Delete ${escapeHtml(room.name)}"><span class="material-symbols-rounded">delete</span></button>
          ${eids.length > 0 ? `
            <div class="room-entities">
              ${eids.map((eid) => {
                const pos = room.entityIds[eid] || {}
                return `
                  <div class="room-entity-row">
                    <span class="room-entity-name">${escapeHtml(eid.split('.')[1])}</span>
                    <div class="bp-pos-inputs">
                      <label>X <input type="number" class="bp-pos-x" min="0" max="100" value="${pos.x ?? ''}" data-room="${i}" data-entity="${escapeHtml(eid)}" /></label>
                      <label>Y <input type="number" class="bp-pos-y" min="0" max="100" value="${pos.y ?? ''}" data-room="${i}" data-entity="${escapeHtml(eid)}" /></label>
                    </div>
                  </div>
                `
              }).join('')}
            </div>
          ` : ''}
        </div>
      `
    }).join('')}
  </div>`
}

function padTime(value) {
  return value.trim().padStart(5, '0')
}

export function SettingsPage({ reload = () => location.reload(), reloadDelay = 1500 } = {}) {
  const el = document.createElement('div')
  el.className = 'page settings-page'

  function render() {
    const locs = store.weatherLocations
    const rooms = store.rooms
    const wall = store.wallPanel
    el.innerHTML = `
      <div class="settings-list">
        <div class="settings-column settings-column-main">
          <div class="settings-group">
            <h2>${t('settings.language')}</h2>
            <div class="settings-segment">
              <button class="settings-btn${store.language === 'english' ? ' active' : ''}" type="button" data-setting="language" data-value="english">${t('settings.english')}</button>
              <button class="settings-btn${store.language === 'norwegian' ? ' active' : ''}" type="button" data-setting="language" data-value="norwegian">${t('settings.norwegian')}</button>
            </div>
          </div>

          <div class="settings-group">
            <h2>${t('settings.units')}</h2>
            <div class="settings-segment">
              <button class="settings-btn${store.units === 'metric' ? ' active' : ''}" type="button" data-setting="units" data-value="metric">${t('settings.metric')}</button>
              <button class="settings-btn${store.units === 'imperial' ? ' active' : ''}" type="button" data-setting="units" data-value="imperial">${t('settings.imperial')}</button>
            </div>
          </div>

          <div class="settings-group">
            <h2>${t('wall.title')}</h2>
            <form class="wall-settings">
              <label><input name="nightDimming" type="checkbox"${wall.nightDimming ? ' checked' : ''}> ${t('wall.night_dimming')}</label>
              <div class="wall-settings-times">
                <label>${t('wall.from')} <input name="nightStart" class="time-24" type="text" inputmode="numeric" pattern="([01]?[0-9]|2[0-3]):[0-5][0-9]" maxlength="5" placeholder="tt:mm" required value="${wall.nightStart}"></label>
                <label>${t('wall.until')} <input name="nightEnd" class="time-24" type="text" inputmode="numeric" pattern="([01]?[0-9]|2[0-3]):[0-5][0-9]" maxlength="5" placeholder="tt:mm" required value="${wall.nightEnd}"></label>
              </div>
              <label>${t('wall.return_home')} <input name="homeAfter" type="number" min="0" max="180" step="1" value="${wall.homeAfter}" required></label>
              <button type="submit" class="settings-action-btn">${t('wall.save')}</button>
            </form>
          </div>

          <div class="settings-group">
            <h2>${t('weather.manage_locations')} (${locs.length})</h2>
            ${renderWeatherLocations(locs)}
          </div>

          <div class="settings-group">
            <h2>Import / Export</h2>
            <div style="display:flex;gap:12px;flex-wrap:wrap">
              <button class="settings-action-btn" type="button" id="export-btn" style="width:260px">Export Settings</button>
              <button class="settings-action-btn" type="button" id="import-btn" style="width:260px">Import Settings</button>
            </div>
            <div style="display:flex;gap:12px;flex-wrap:wrap;margin-top:12px">
              <button class="settings-action-btn" type="button" id="export-server-btn" style="width:260px">Export to Server</button>
              <button class="settings-action-btn" type="button" id="import-server-btn" style="width:260px">Import from Server</button>
            </div>
            <input type="file" id="import-file" accept=".json" style="display:none" />
            <div id="server-msg" style="font-size:18px;margin-top:12px"></div>
            ${_importError ? `<p style="color:#ffd2d2;font-size:18px;margin-top:12px">${escapeHtml(_importError)}</p>` : ''}
          </div>

          <div class="settings-group">
            <div style="display:flex;gap:12px;flex-wrap:wrap;align-items:center">
              <span style="color:var(--muted);font-size:20px">${t('update.version', { version: appRelease(), build: appBuild() })}</span>
              <button class="settings-action-btn" type="button" id="refresh-btn">Refresh App</button>
              <button class="settings-action-btn" type="button" id="ha-browser-login">${t('connection.browser_login')}</button>
            </div>
            <div style="display:flex;gap:12px;flex-wrap:wrap;align-items:center;margin-top:12px">
              <button class="settings-action-btn" type="button" id="update-check-btn">${t('update.check')}</button>
              <button class="settings-action-btn" type="button" id="update-install-btn" hidden></button>
            </div>
            <div id="update-msg" role="status" style="font-size:18px;margin-top:12px"></div>
          </div>
        </div>

        <div class="settings-column settings-column-rooms">
          <div class="settings-group">
            <h2>Rooms (${rooms.length})</h2>
            ${renderRooms(rooms)}
          </div>
        </div>
      </div>
    `

    el.querySelector('#refresh-btn')?.addEventListener('click', () => location.reload())
    setupUpdate()
    const wallForm = el.querySelector('.wall-settings')
    const nightToggle = wallForm.elements.nightDimming
    let wallChanged = false
    function syncNightFields() {
      wallForm.elements.nightStart.disabled = !nightToggle.checked
      wallForm.elements.nightEnd.disabled = !nightToggle.checked
    }
    syncNightFields()
    nightToggle.addEventListener('change', syncNightFields)
    wallForm.addEventListener('input', () => { wallChanged = true })
    wallForm.addEventListener('submit', (event) => {
      event.preventDefault()
      store.setWallPanel({
        nightDimming: nightToggle.checked,
        nightStart: padTime(wallForm.elements.nightStart.value) || wall.nightStart,
        nightEnd: padTime(wallForm.elements.nightEnd.value) || wall.nightEnd,
        homeAfter: wallForm.elements.homeAfter.valueAsNumber,
      })
      wallChanged = false
      store.showToast(t('wall.saved'))
    })
    el._canAutoReturn = () => !wallChanged
    el.querySelector('#ha-browser-login')?.addEventListener('click', () => {
      try {
        beginBrowserLogin(store.connectionUrl)
      } catch (error) {
        store.showToast(error.message)
      }
    })

    el.querySelectorAll('[data-setting]').forEach((btn) => {
      btn.addEventListener('click', () => {
        store[btn.dataset.setting] = btn.dataset.value
        render()
      })
    })

    el.querySelectorAll('.loc-delete-btn[data-index]').forEach((btn) => {
      btn.addEventListener('click', () => {
        store.removeWeatherLocation(parseInt(btn.dataset.index))
        render()
      })
    })

    el.querySelectorAll('[data-room-index]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const rooms = [...store.rooms]
        rooms.splice(parseInt(btn.dataset.roomIndex), 1)
        store.setRooms(rooms)
        render()
      })
    })

    el.querySelectorAll('.bp-pos-x, .bp-pos-y').forEach((input) => {
      input.addEventListener('change', () => {
        const rooms = [...store.rooms]
        const ri = parseInt(input.dataset.room)
        const eid = input.dataset.entity
        if (!rooms[ri].entityIds[eid] || typeof rooms[ri].entityIds[eid] !== 'object') {
          rooms[ri].entityIds[eid] = {}
        }
        const val = parseInt(input.value)
        if (!isNaN(val)) {
          if (input.classList.contains('bp-pos-x')) {
            rooms[ri].entityIds[eid].x = Math.max(0, Math.min(100, val))
          } else {
            rooms[ri].entityIds[eid].y = Math.max(0, Math.min(100, val))
          }
        }
        store.setRooms(rooms)
      })
    })

    el.querySelector('#export-btn')?.addEventListener('click', () => {
      const json = store.exportSettings()
      const blob = new Blob([json], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = 'hapanel-settings.json'
      a.click()
      URL.revokeObjectURL(url)
    })

    const fileInput = el.querySelector('#import-file')
    el.querySelector('#import-btn')?.addEventListener('click', () => fileInput?.click())

    fileInput?.addEventListener('change', (e) => {
      const file = e.target.files?.[0]
      if (!file) return
      const reader = new FileReader()
      reader.onload = (ev) => {
        const ok = store.importSettings(ev.target.result)
        _importError = ok ? null : 'Failed to parse settings file.'
        render()
      }
      reader.readAsText(file)
      fileInput.value = ''
    })

    const serverMsg = el.querySelector('#server-msg')

    el.querySelector('#export-server-btn')?.addEventListener('click', async () => {
      serverMsg.textContent = 'Saving\u2026'
      serverMsg.style.color = 'var(--muted)'
      try {
        await store.exportToServer()
        serverMsg.style.color = '#8fda8f'
        serverMsg.textContent = 'Settings saved to server.'
      } catch (err) {
        serverMsg.style.color = '#ffd2d2'
        serverMsg.textContent = err.message || 'Failed to save to server.'
      }
    })

    el.querySelector('#import-server-btn')?.addEventListener('click', async () => {
      serverMsg.textContent = 'Loading\u2026'
      serverMsg.style.color = 'var(--muted)'
      try {
        await store.importFromServer()
        render()
        const message = el.querySelector('#server-msg')
        message.style.color = '#8fda8f'
        message.textContent = 'Settings loaded from server.'
      } catch (err) {
        serverMsg.style.color = '#ffd2d2'
        serverMsg.textContent = err.message || 'Failed to load from server.'
      }
    })
  }

  function setupUpdate() {
    const checkBtn = el.querySelector('#update-check-btn')
    const installBtn = el.querySelector('#update-install-btn')
    const message = el.querySelector('#update-msg')
    let latest = null

    function show(text, color = 'var(--muted)') {
      message.textContent = text
      message.style.color = color
    }

    function fail(err) {
      show(err.code === 'not_configured' ? err.message : t('update.failed', { error: err.message }), '#ffd2d2')
    }

    checkBtn.addEventListener('click', async () => {
      checkBtn.disabled = true
      installBtn.hidden = true
      show(t('update.checking'))
      try {
        const answer = await store.checkForUpdate()
        latest = answer.latest
        if (answer.available) {
          show(t('update.available', { version: answer.latest, installed: answer.installed || '?' }), '#8fda8f')
          installBtn.textContent = t('update.install', { version: answer.latest })
          installBtn.hidden = false
        } else {
          show(t('update.latest', { version: answer.installed || answer.latest }), '#8fda8f')
        }
      } catch (err) {
        fail(err)
      } finally {
        checkBtn.disabled = false
      }
    })

    installBtn.addEventListener('click', async () => {
      checkBtn.disabled = true
      installBtn.disabled = true
      show(t('update.installing', { version: latest }))
      try {
        const answer = await store.installUpdate()
        installBtn.hidden = true
        show(t('update.installed', { version: answer.installed }), '#8fda8f')
        setTimeout(reload, reloadDelay)
      } catch (err) {
        fail(err)
        checkBtn.disabled = false
        installBtn.disabled = false
      }
    })
  }

  render()
  return el
}
