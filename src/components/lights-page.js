import { ScheduleEditor } from './schedule-editor.js'
import { escapeHtml } from '../html.js'
import { store, onChange } from '../store.js'
import { t } from '../i18n.js'
import { ApartmentBlueprint } from './apartment-blueprint.js'

let _selectedRoom = null
let _selectedIndex = 0

// Lights that are in no room are gathered under one entry, after the rooms.
const OTHER = '__other__'

// The left column lists the rooms from Settings. A light that is in no room joins the room with the same
// name as its Home Assistant area; otherwise it goes under OTHER.
function getRoomKey(entity) {
  const rooms = store.rooms
  for (const room of rooms) {
    if (Object.hasOwn(room.entityIds, entity.entity_id)) return room.name
  }
  const area = store.getEntityArea(entity.entity_id)?.trim().toLowerCase()
  const sameName = area && rooms.find((room) => room.name.trim().toLowerCase() === area)
  return sameName ? sameName.name : OTHER
}

function displayName(key) {
  return key === OTHER ? t('light.other_lights') : key
}

function groupByRoom(lights) {
  const groups = Object.create(null)
  for (const room of store.rooms) {
    groups[room.name] = []
  }
  for (const light of lights) {
    const room = getRoomKey(light)
    const group = groups[room] ??= []
    group.push(light)
  }
  // Sort lights within each room by settings entityIds order
  for (const room of store.rooms) {
    const list = groups[room.name]
    if (list && list.length > 1) {
      const ids = Object.keys(room.entityIds)
      list.sort((a, b) => {
        const ia = ids.indexOf(a.entity_id)
        const ib = ids.indexOf(b.entity_id)
        return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib)
      })
    }
  }
  return groups
}

function LightControl(entity, roomTitle) {
  const card = document.createElement('div')
  const isOn = entity.state === 'on'
  const bri = entity.attributes?.brightness
  // A light that is on shows at least 1 %; one that reports no brightness counts as full.
  const pct = !isOn ? 0 : bri == null ? 100 : Math.max(1, Math.min(100, Math.round((bri / 255) * 100)))
  const name = entity.attributes?.friendly_name || entity.entity_id.split('.')[1]
  const modes = entity.attributes?.supported_color_modes
  const canDim = isOn ? (entity.attributes?.brightness != null) : (modes && modes.length > 0 && !modes.includes('onoff'))

  if (!canDim) {
    card.className = 'light-card toggle-only'
    card.innerHTML = `
      <h2 class="lc-room">${escapeHtml(roomTitle || name)}</h2>
      <div class="lc-toggle-wrap">
        <button class="lc-toggle${isOn ? ' on' : ''}" type="button" aria-label="${t('light.toggle')} ${escapeHtml(name)}">
          <span class="material-symbols-rounded" style="font-variation-settings:'FILL' ${isOn ? 1 : 0}, 'wght' 300, 'GRAD' 0">lightbulb</span>
          <span class="lc-toggle-label">${isOn ? t('light.on') : t('light.off')}</span>
        </button>
      </div>
    `
    card.querySelector('.lc-toggle')?.addEventListener('click', () => store.toggleEntity(entity.entity_id))
    return card
  }

  card.className = `light-card${isOn ? ' on' : ''}`
  card.style.setProperty('--pct', pct)

  card.innerHTML = `
    <h2 class="lc-room">${escapeHtml(roomTitle || name)}</h2>
    <div class="lc-dial-wrap">
      <span class="lc-off-label">${t('light.off')}</span>
      <span class="lc-on-label">${t('light.on')}</span>
      <button class="lc-dial" type="button" aria-label="${t('light.toggle')} ${escapeHtml(name)}">
        <span class="lc-track"></span>
        <span class="lc-indicator"></span>
        <span class="lc-center">
          <span class="lc-pct">${isOn ? pct + '%' : t('light.off')}</span>
          <span class="lc-sun material-symbols-rounded" style="font-variation-settings:'FILL' ${isOn ? 1 : 0}, 'wght' 300, 'GRAD' 0">lightbulb</span>
        </span>
      </button>
    </div>
    <div class="lc-dots" aria-hidden="true">
      ${[0, 25, 50, 75].map((dot) => `<span class="${pct >= dot && isOn ? 'active' : ''}"></span>`).join('')}
    </div>
  `

  const dial = card.querySelector('.lc-dial')
  const dialWrap = card.querySelector('.lc-dial-wrap')
  const center = card.querySelector('.lc-center')
  const pctEl = card.querySelector('.lc-pct')
  const indicator = card.querySelector('.lc-indicator')
  let dragging = false
  let counted = false // whether this drag is included in window._lightsDragCount
  let pendingPct = pct

  function updateIndicator(pctVal) {
    const angleRad = (135 + Math.max(0, Math.min(100, pctVal)) * 2.7) * Math.PI / 180
    const size = dialWrap.offsetWidth
    const radius = dialWrap.offsetWidth * 0.376
    indicator.style.left = (size / 2 + radius * Math.cos(angleRad)) + 'px'
    indicator.style.top = (size / 2 + radius * Math.sin(angleRad)) + 'px'
  }

  function setVisual(nextPct) {
    pendingPct = Math.max(nextPct === 0 ? 0 : 1, Math.min(100, Math.round(nextPct)))
    card.style.setProperty('--pct', pendingPct)
    pctEl.textContent = pendingPct === 0 ? t('light.off') : pendingPct + '%'
    updateIndicator(pendingPct)
  }

  requestAnimationFrame(() => updateIndicator(pct))
  let ro = null
  if ('ResizeObserver' in window) {
    ro = new ResizeObserver(() => updateIndicator(pendingPct))
    ro.observe(dialWrap)
  }

  function pctFromPointer(event) {
    const rect = dial.getBoundingClientRect()
    const x = event.clientX - rect.left - rect.width / 2
    const y = event.clientY - rect.top - rect.height / 2
    let angle = Math.atan2(y, x) * 180 / Math.PI
    angle = (angle + 360 - 135) % 360
    return Math.min(100, Math.max(1, (angle / 270) * 100))
  }

  function commitBrightness() {
    const brightness = Math.round((pendingPct / 100) * 255)
    store.callService('light', 'turn_on', { brightness }, entity.entity_id)
  }

  function onPointerMove(event) {
    if (!counted) window._lightsDragCount = (window._lightsDragCount || 0) + 1
    counted = true
    dragging = true
    setVisual(pctFromPointer(event))
  }

  function stopListening() {
    if (counted) window._lightsDragCount = Math.max(0, (window._lightsDragCount || 0) - 1)
    counted = false
    document.removeEventListener('pointermove', onPointerMove)
    document.removeEventListener('pointerup', onPointerUp)
  }

  function onPointerUp(event) {
    if (dragging) {
      setVisual(pctFromPointer(event))
      commitBrightness()
    }
    stopListening()
  }

  // Also called when the page re-renders or closes, possibly in the middle of a drag.
  card._cleanup = () => {
    ro?.disconnect()
    stopListening()
    dragging = false
  }

  dial.addEventListener('pointerdown', () => {
    dragging = false
    document.addEventListener('pointermove', onPointerMove)
    document.addEventListener('pointerup', onPointerUp)
  })

  dial.addEventListener('click', () => {
    if (dragging) return
    store.toggleEntity(entity.entity_id)
  })

  center.addEventListener('click', (event) => {
    event.stopPropagation()
    const nextPct = pendingPct || 100
    setVisual(nextPct)
    const brightness = Math.round((nextPct / 100) * 255)
    store.callService('light', 'turn_on', { brightness }, entity.entity_id)
  })

  card.querySelector('.lc-off-label').addEventListener('click', () => {
    store.callService('light', 'turn_off', {}, entity.entity_id)
    setVisual(0)
  })

  card.querySelector('.lc-on-label').addEventListener('click', () => {
    store.callService('light', 'turn_on', { brightness: 255 }, entity.entity_id)
    setVisual(100)
  })

  return card
}

export function LightsPage() {
  const el = document.createElement('div')
  el.className = 'page panel-page lights-page'
  let scheduleEditor
  let blueprint
  let sx = 0, sy = 0, swiping = false, draggingCarousel = false
  let _lightsView = 'list'
  let _savedScroll = 0

  function lightCarouselGap(track) {
    return parseFloat(getComputedStyle(track).getPropertyValue('--lc-gap')) || 0
  }

  function setLightCarouselTransform(track, extraPx = 0) {
    const gap = lightCarouselGap(track)
    track.style.transform = `translateX(calc(-${_selectedIndex * 100}% - ${gap * _selectedIndex}px + ${extraPx}px))`
  }

  function updateLightCarousel() {
    const track = el.querySelector('.lc-carousel')
    if (track) {
      track.classList.remove('dragging')
      setLightCarouselTransform(track)
    }
    el.querySelectorAll('.lc-nav-dots span').forEach((dot, i) => {
      dot.classList.toggle('active', i === _selectedIndex)
    })
  }

  function selectLightIndex(index, count) {
    if (!count) return
    _selectedIndex = (index + count) % count
    updateLightCarousel()
  }

  function render() {
    if (_lightsView === 'blueprint' && blueprint && el.contains(blueprint)) {
      blueprint.refresh()
      return
    }
    if (_lightsView === 'schedule' && scheduleEditor && el.contains(scheduleEditor)) return
    el.querySelectorAll('.light-card').forEach((card) => card._cleanup?.())
    const lights = store.getEntitiesByDomain('light')
    const groups = groupByRoom(lights)
    const roomKeys = Object.keys(groups)

    if (!_selectedRoom || !groups[_selectedRoom]) {
      _selectedRoom = roomKeys[0] || null
      _selectedIndex = 0
    }

    const currentLights = groups[_selectedRoom] || []
    if (_selectedIndex >= currentLights.length) _selectedIndex = 0
    const currentLight = currentLights[_selectedIndex]

    if (_lightsView === 'blueprint') {
      el.innerHTML = `
        <div class="lights-frame">
          <div class="lights-tabs" aria-label="${t('light.lighting_views')}">
            <button class="lights-tab active" type="button" data-lights-view="blueprint">${t('light.blueprint')}</button>
            <button class="lights-tab" type="button" data-lights-view="list">${t('light.list')}</button>
            <button class="lights-tab" type="button" data-lights-view="scenes">${t('light.scenes')}</button>
            <button class="lights-tab" type="button" data-lights-view="schedule">${t('light.schedule')}</button>
          </div>
        </div>
      `

      el.querySelectorAll('[data-lights-view]').forEach((btn) => {
        btn.addEventListener('click', () => {
          _lightsView = btn.dataset.lightsView
          render()
        })
      })
      blueprint = ApartmentBlueprint('light', id => store.toggleEntity(id))
      el.querySelector('.lights-frame').appendChild(blueprint)
      return
    }

    if (_lightsView === 'scenes') {
      const scenes = store.getEntitiesByDomain('scene')
      el.innerHTML = `
        <div class="lights-frame">
          <div class="lights-tabs" aria-label="${t('light.lighting_views')}">
            <button class="lights-tab" type="button" data-lights-view="blueprint">${t('light.blueprint')}</button>
            <button class="lights-tab" type="button" data-lights-view="list">${t('light.list')}</button>
            <button class="lights-tab active" type="button" data-lights-view="scenes">${t('light.scenes')}</button>
            <button class="lights-tab" type="button" data-lights-view="schedule">${t('light.schedule')}</button>
          </div>
          <div class="scenes-grid">
            ${scenes.length === 0 ? `<div class="empty-state">${t('light.no_scenes')}</div>` : ''}
            ${scenes.map((s) => `
              <button class="scene-btn" type="button" data-entity="${escapeHtml(s.entity_id)}">
                <span class="material-symbols-rounded" style="font-variation-settings:'FILL' 0, 'wght' 300, 'GRAD' 0">palette</span>
                <span class="scene-btn-name">${escapeHtml(s.attributes?.friendly_name || s.entity_id.split('.')[1])}</span>
              </button>
            `).join('')}
          </div>
        </div>
      `
      el.querySelectorAll('.scene-btn').forEach((btn) => {
        btn.addEventListener('click', () => store.callService('scene', 'turn_on', {}, btn.dataset.entity))
      })
      el.querySelectorAll('[data-lights-view]').forEach((btn) => {
        btn.addEventListener('click', () => {
          _lightsView = btn.dataset.lightsView
          render()
        })
      })
      return
    }

    if (_lightsView === 'schedule') {
      el.innerHTML = `
        <div class="hvac-schedule-page">
          <div class="lights-tabs" aria-label="${t('light.lighting_views')}">
            <button class="lights-tab" type="button" data-lights-view="blueprint">${t('light.blueprint')}</button>
            <button class="lights-tab" type="button" data-lights-view="list">${t('light.list')}</button>
            <button class="lights-tab" type="button" data-lights-view="scenes">${t('light.scenes')}</button>
            <button class="lights-tab active" type="button">${t('light.schedule')}</button>
          </div>
        </div>
      `
      scheduleEditor = ScheduleEditor('light', lights, currentLight?.entity_id)
      el.querySelector('.hvac-schedule-page').appendChild(scheduleEditor)
      el.querySelectorAll('[data-lights-view]').forEach((btn) => {
        btn.addEventListener('click', () => {
          scheduleEditor?.cleanup?.()
          scheduleEditor = null
          _lightsView = btn.dataset.lightsView
          render()
        })
      })
      return
    }

    el.innerHTML = `
      ${lights.length === 0 ? `<div class="empty-state">${t('light.no_lights')}</div>` : ''}
      <div class="lights-frame">
        <div class="lights-tabs" aria-label="${t('light.lighting_views')}">
        <button class="lights-tab" type="button" data-lights-view="blueprint">${t('light.blueprint')}</button>
        <button class="lights-tab active" type="button">${t('light.list')}</button>
        <button class="lights-tab" type="button" data-lights-view="scenes">${t('light.scenes')}</button>
        <button class="lights-tab" type="button" data-lights-view="schedule">${t('light.schedule')}</button>
        </div>
        <div class="split-layout lights-layout">
        <section class="entity-list lights-room-list">
          ${roomKeys.map((room) => `
            <button class="entity-row${_selectedRoom === room ? ' active' : ''}" type="button" data-room="${escapeHtml(room)}">
              <span>${escapeHtml(displayName(room))}</span>
            </button>
          `).join('')}
        </section>
        <section class="control-stage lc-stage">
          <div class="control-shell"></div>
        </section>
        </div>
      </div>
    `

    const roomList = el.querySelector('.lights-room-list')
    if (roomList) roomList.scrollTop = _savedScroll

    el.querySelectorAll('[data-room]').forEach((row) => {
      row.addEventListener('click', () => {
        _savedScroll = el.querySelector('.lights-room-list')?.scrollTop || 0
        _selectedRoom = row.dataset.room
        _selectedIndex = 0
        render()
      })
    })

    el.querySelectorAll('[data-lights-view]').forEach((btn) => {
      btn.addEventListener('click', () => {
        _lightsView = btn.dataset.lightsView
        render()
      })
    })

    if (currentLight) {
      const shell = el.querySelector('.control-shell')
      const carousel = document.createElement('div')
      carousel.className = 'lc-carousel'
      carousel.style.setProperty('--lc-index', _selectedIndex)
      currentLights.forEach((light) => {
        const slide = document.createElement('div')
        slide.className = 'lc-slide'
        slide.appendChild(LightControl(light, light.attributes?.friendly_name || light.entity_id.split('.')[1]))
        carousel.appendChild(slide)
      })
      carousel.classList.add('dragging')
      shell.appendChild(carousel)
      setLightCarouselTransform(carousel)
      requestAnimationFrame(() => carousel.classList.remove('dragging'))

      if (currentLights.length > 1) {
        const nav = document.createElement('div')
        nav.className = 'lc-nav'
        nav.innerHTML = `
          <button class="lc-nav-btn lc-nav-prev" type="button" data-dir="prev" aria-label="${t('light.previous')}">‹</button>
          <div class="lc-nav-dots">
            ${currentLights.map((_, i) => `<span class="${i === _selectedIndex ? 'active' : ''}"></span>`).join('')}
          </div>
          <button class="lc-nav-btn lc-nav-next" type="button" data-dir="next" aria-label="${t('light.next')}">›</button>
        `
        shell.appendChild(nav)

        nav.querySelectorAll('.lc-nav-btn').forEach((btn) => {
          btn.addEventListener('click', () => {
            const nextIndex = btn.dataset.dir === 'next'
              ? (_selectedIndex + 1) % currentLights.length
              : (_selectedIndex - 1 + currentLights.length) % currentLights.length
            selectLightIndex(nextIndex, currentLights.length)
          })
        })

        nav.querySelectorAll('.lc-nav-dots span').forEach((dot, i) => {
          dot.addEventListener('click', () => {
            selectLightIndex(i, currentLights.length)
          })
        })
      }
    }
  }

  function onPointerDown(e) {
    if (_lightsView !== 'list') return
    if (!e.target.closest('.lc-stage') || e.target.closest('.lc-dial') || e.target.closest('.lc-center') || e.target.closest('.lc-nav')) return
    sx = e.clientX
    sy = e.clientY
    swiping = true
    draggingCarousel = false
  }

  function onPointerMove(e) {
    if (!swiping) return
    const dx = e.clientX - sx
    const dy = e.clientY - sy
    if (!draggingCarousel && Math.abs(dx) < 8) return
    if (Math.abs(dy) > Math.abs(dx)) return
    const lights = store.getEntitiesByDomain('light')
    const currentLights = groupByRoom(lights)[_selectedRoom] || []
    if (currentLights.length <= 1) return
    draggingCarousel = true
    const atStart = _selectedIndex === 0 && dx > 0
    const atEnd = _selectedIndex === currentLights.length - 1 && dx < 0
    const resistedDx = atStart || atEnd ? dx * 0.28 : dx
    const track = el.querySelector('.lc-carousel')
    if (track) {
      track.classList.add('dragging')
      setLightCarouselTransform(track, resistedDx)
    }
  }

  function onPointerUp(e) {
    if (!swiping) return
    swiping = false
    const lights = store.getEntitiesByDomain('light')
    const currentLights = groupByRoom(lights)[_selectedRoom] || []
    if (currentLights.length <= 1) { sx = 0; updateLightCarousel(); return }
    const dx = e.clientX - sx
    const dy = e.clientY - sy
    sx = 0
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) {
      const next = dx < 0
        ? Math.min(_selectedIndex + 1, currentLights.length - 1)
        : Math.max(_selectedIndex - 1, 0)
      selectLightIndex(next, currentLights.length)
      return
    }
    updateLightCarousel()
  }

  function onPointerCancel() {
    swiping = false
    updateLightCarousel()
  }

  el.addEventListener('pointerdown', onPointerDown)
  el.addEventListener('pointermove', onPointerMove)
  el.addEventListener('pointerup', onPointerUp)
  el.addEventListener('pointercancel', onPointerCancel)

  const unsub = onChange(() => {
    if (window._lightsDragCount > 0) return
    render()
  })
  render()

  el._cleanup = () => {
    scheduleEditor?.cleanup?.()
    el.querySelectorAll('.light-card').forEach((card) => card._cleanup?.())
    el.removeEventListener('pointerdown', onPointerDown)
    el.removeEventListener('pointermove', onPointerMove)
    el.removeEventListener('pointerup', onPointerUp)
    el.removeEventListener('pointercancel', onPointerCancel)
    unsub()
  }
  el._canAutoReturn = () => {
    if (_lightsView === 'blueprint') return blueprint?.canAutoReturn() ?? true
    if (_lightsView === 'schedule') return scheduleEditor?.canAutoReturn?.() ?? true
    return true
  }
  return el
}
