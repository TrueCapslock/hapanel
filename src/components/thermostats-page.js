import { temperatureLabel } from '../units.js'
import { ScheduleEditor } from './schedule-editor.js'
import { escapeHtml } from '../html.js'
import { store, onChange } from '../store.js'
import { t } from '../i18n.js'
import { ApartmentBlueprint } from './apartment-blueprint.js'

let _hvacView = 'list'

function ThermostatControl(entity) {
  const card = document.createElement('div')
  const a = entity.attributes || {}
  const current = a.current_temperature
  const target = a.temperature
  const mode = entity.state
  const modes = a.hvac_modes || []
  const hvacAction = a.hvac_action || 'idle'
  const isHeating = hvacAction === 'heating'

  card.className = 'hvac-control'
  const minT = a.min_temp ?? 10
  const maxT = a.max_temp ?? 32
  const rangeT = maxT - minT
  const tempVal = target ?? current ?? 22
  const tempPct = rangeT > 0 ? ((tempVal - minT) / rangeT) * 100 : 50
  const availableModes = modes.length ? modes : ['off', 'heat_cool']
  const autoMode = availableModes.find((m) => m === 'heat_cool' || m === 'auto')
  const visibleModes = ['off', autoMode].filter((m) => m && availableModes.includes(m))
  card.style.setProperty('--temp-pct', tempPct)

  function isModeActive(nextMode) {
    if (nextMode === mode) return true
    return (nextMode === 'auto' || nextMode === 'heat_cool') && (mode === 'auto' || mode === 'heat_cool')
  }

  card.innerHTML = `
    <div class="hvac-dial-area">
      <div class="hvac-dial-wrap">
        <div class="hvac-ring"></div>
        <span class="hvac-indicator"></span>
        <button class="hvac-dial" type="button" aria-label="${t('hvac.set_temperature')}">
          <div class="hvac-dial-center">
            <div class="hvac-set-temp">
              <span>${temperatureLabel(tempVal)}</span>
            </div>
            <div class="hvac-dial-temp">${temperatureLabel(current)}</div>
            <span class="hvac-action ${isHeating ? 'heating' : 'idle'}" aria-label="${isHeating ? t('hvac.heating') : t('hvac.idle')}">
              <span class="hvac-action-dot"></span>
            </span>
          </div>
        </button>
      </div>
    </div>
    <div class="hvac-controls">
      <div class="hvac-button-group mode-group">
        <div class="hvac-segment-grid mode-grid">
          ${visibleModes.map((m) => `
            <button class="hvac-seg-btn${isModeActive(m) ? ' active' : ''}" type="button" data-mode="${m}">${m === 'heat_cool' || m === 'auto' ? t('hvac.auto') : m}</button>
          `).join('')}
        </div>
      </div>
    </div>
  `

  const indicator = card.querySelector('.hvac-indicator')
  const dialWrap = card.querySelector('.hvac-dial-wrap')
  const dial = card.querySelector('.hvac-dial')
  const setTempEl = card.querySelector('.hvac-set-temp > span')
  let dragging = false
  let pendingTemp = tempVal

  function tempFromPointer(event) {
    const rect = dial.getBoundingClientRect()
    const x = event.clientX - rect.left - rect.width / 2
    const y = event.clientY - rect.top - rect.height / 2
    let angle = Math.atan2(y, x) * 180 / Math.PI
    angle = (angle + 360 - 135) % 360
    const pct = Math.min(100, Math.max(0, (angle / 270) * 100))
    const temperature = minT + (pct / 100) * rangeT
    const step = a.target_temp_step || 0.5
    return Math.round((minT + Math.round((temperature - minT) / step) * step) * 1000) / 1000
  }

  function updateIndicator(temp) {
    const pct = Math.max(0, Math.min(100, rangeT > 0 ? ((temp - minT) / rangeT) * 100 : 50))
    const angleRad = (135 + pct * 2.7) * Math.PI / 180
    const size = dialWrap.offsetWidth
    const r = size * 0.376
    const cx = size / 2
    const cy = size / 2
    const indicatorRadius = (indicator.offsetWidth || 28) / 2
    const x = cx + r * Math.cos(angleRad) - indicatorRadius
    const y = cy + r * Math.sin(angleRad) - indicatorRadius
    indicator.style.left = x + 'px'
    indicator.style.top = y + 'px'
    card.style.setProperty('--temp-pct', pct)
  }

  function setVisual(nextTemp) {
    pendingTemp = Math.max(minT, Math.min(maxT, nextTemp))
    setTempEl.textContent = temperatureLabel(pendingTemp)
    updateIndicator(pendingTemp)
  }

  requestAnimationFrame(() => updateIndicator(tempVal))
  let ro = null
  if ('ResizeObserver' in window) {
    ro = new ResizeObserver(() => updateIndicator(pendingTemp))
    ro.observe(dialWrap)
  }

  function commitTemp() {
    store.callService('climate', 'set_temperature', { temperature: pendingTemp }, entity.entity_id)
  }

  let counted = false // whether this drag is included in window._hvacDragCount

  function onPointerMove(event) {
    if (!counted) window._hvacDragCount = (window._hvacDragCount || 0) + 1
    counted = true
    dragging = true
    setVisual(tempFromPointer(event))
  }

  function stopListening() {
    if (counted) window._hvacDragCount = Math.max(0, (window._hvacDragCount || 0) - 1)
    counted = false
    document.removeEventListener('pointermove', onPointerMove)
    document.removeEventListener('pointerup', onPointerUp)
  }

  function onPointerUp(event) {
    if (dragging) {
      setVisual(tempFromPointer(event))
      commitTemp()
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

  dial.addEventListener('click', (event) => {
    // Enter/Space give a click without a pointer position (detail 0); the arrow keys adjust instead.
    if (dragging || event.detail === 0) return
    setVisual(tempFromPointer(event))
    commitTemp()
  })

  dial.addEventListener('keydown', (event) => {
    const direction = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[event.key]
    if (!direction) return
    event.preventDefault()
    const step = a.target_temp_step || 0.5
    const next = Math.round((pendingTemp + direction * step) * 1000) / 1000
    if (Math.max(minT, Math.min(maxT, next)) === pendingTemp) return
    setVisual(next)
    commitTemp()
  })

  card.querySelectorAll('[data-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      store.callService('climate', 'set_hvac_mode', { hvac_mode: btn.dataset.mode }, entity.entity_id)
    })
  })

  return card
}

export function ThermostatsPage() {
  const el = document.createElement('div')
  el.className = 'page panel-page thermostats-page'
  let scheduleEditor
  let blueprint
  let scheduleEntityIds
  let lastSignature = ''

  function climateSignature() {
    const climates = store.getEntitiesByDomain('climate')
    return JSON.stringify({
      units: store.units,
      selectedClimateId: store.selectedClimateId,
      climates: climates.map((c) => ({
        entity_id: c.entity_id,
        state: c.state,
        attributes: c.attributes,
      })),
    })
  }

  function cleanupControls() {
    el.querySelectorAll('.hvac-control').forEach((card) => card._cleanup?.())
  }

  function render() {
    lastSignature = climateSignature()
    if (_hvacView === 'blueprint' && blueprint && el.contains(blueprint)) {
      blueprint.refresh()
      return
    }
    cleanupControls()
    const climates = store.getEntitiesByDomain('climate')
    const selected = climates.find((entity) => entity.entity_id === store.selectedClimateId) || climates[0]

    if (_hvacView === 'blueprint') {
      el.innerHTML = `
        <div class="hvac-frame">
          <div class="hvac-tabs" aria-label="${t('hvac.hvac_views')}">
            <button class="hvac-tab active" type="button" data-hvac-view="blueprint">${t('hvac.blueprint')}</button>
            <button class="hvac-tab" type="button" data-hvac-view="list">${t('hvac.list')}</button>
            <button class="hvac-tab" type="button" data-hvac-view="schedule">${t('hvac.schedule')}</button>
          </div>
        </div>
      `

      el.querySelectorAll('[data-hvac-view]').forEach((btn) => {
        btn.addEventListener('click', () => {
          _hvacView = btn.dataset.hvacView
          render()
        })
      })
      blueprint = ApartmentBlueprint('climate', (id) => {
        store.selectClimate(id)
        _hvacView = 'list'
        render()
      })
      el.querySelector('.hvac-frame').appendChild(blueprint)
      return
    }

    if (_hvacView === 'schedule') {
      const entityIds = JSON.stringify(climates.map((entity) => [entity.entity_id, entity.isDemo]))
      if (scheduleEditor && scheduleEntityIds === entityIds && el.contains(scheduleEditor)) return
      scheduleEditor?.cleanup?.()
      scheduleEntityIds = entityIds
      el.innerHTML = `
        <div class="hvac-schedule-page">
          <div class="hvac-tabs" aria-label="${t('hvac.hvac_views')}">
            <button class="hvac-tab" type="button" data-hvac-view="blueprint">${t('hvac.blueprint')}</button>
            <button class="hvac-tab" type="button" data-hvac-view="list">${t('hvac.list')}</button>
            
            <button class="hvac-tab active" type="button">${t('hvac.schedule')}</button>
          </div>
        </div>
      `
      scheduleEditor = ScheduleEditor('climate', climates, selected?.entity_id)
      el.querySelector('.hvac-schedule-page').appendChild(scheduleEditor)
      el.querySelectorAll('[data-hvac-view]').forEach((btn) => {
        btn.addEventListener('click', () => {
          scheduleEditor?.cleanup?.()
          scheduleEditor = null
          _hvacView = btn.dataset.hvacView
          render()
        })
      })
      return
    }

    el.innerHTML = `
      ${climates.length === 0 ? `<div class="empty-state">${t('hvac.no_thermostats')}</div>` : ''}
      <div class="hvac-frame">
        <div class="hvac-tabs" aria-label="${t('hvac.hvac_views')}">
          <button class="hvac-tab" type="button" data-hvac-view="blueprint">${t('hvac.blueprint')}</button>
          <button class="hvac-tab active" type="button" data-hvac-view="list">${t('hvac.list')}</button>
          <button class="hvac-tab" type="button" data-hvac-view="schedule">${t('hvac.schedule')}</button>
        </div>
        <div class="split-layout hvac-layout">
        <section class="entity-list hvac-list">
          ${climates.map((c) => `
            <button class="entity-row${selected?.entity_id === c.entity_id ? ' active' : ''}" type="button" data-entity="${escapeHtml(c.entity_id)}">
              <span>${escapeHtml(c.attributes?.friendly_name || c.entity_id.split('.')[1])}</span>
              <strong>${temperatureLabel(c.attributes?.current_temperature ?? c.attributes?.temperature)}</strong>
            </button>
          `).join('')}
        </section>
        <section class="control-stage hvac-stage">
          <div class="control-shell"></div>
        </section>
        </div>
      </div>
    `

    el.querySelectorAll('.entity-row').forEach((row) => {
      row.addEventListener('click', () => store.selectClimate(row.dataset.entity))
    })

    el.querySelectorAll('[data-hvac-view]').forEach((btn) => {
      btn.addEventListener('click', () => {
        _hvacView = btn.dataset.hvacView
        render()
      })
    })

    if (selected) {
      el.querySelector('.control-shell').appendChild(ThermostatControl(selected))
    }
  }

  const unsub = onChange(() => {
    if (window._hvacDragCount > 0) return
    const signature = climateSignature()
    if (_hvacView === 'blueprint' || signature !== lastSignature) render()
  })
  render()

  el._cleanup = () => {
    scheduleEditor?.cleanup?.()
    cleanupControls()
    unsub()
  }
  el._canAutoReturn = () => {
    if (_hvacView === 'blueprint') return blueprint?.canAutoReturn() ?? true
    if (_hvacView === 'schedule') return scheduleEditor?.canAutoReturn?.() ?? true
    return true
  }
  return el
}
