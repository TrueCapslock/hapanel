import { escapeHtml } from '../html.js'
import { store } from '../store.js'
import { t } from '../i18n.js'
import { copyMondayToWorkweek, weekdays } from '../api/schedules.js'
import { displayTemperature, displayTemperatureUnit, nativeTemperature } from '../units.js'

const minutesPerDay = 24 * 60
const dragThreshold = 5

function timeInMinutes(time) {
  const [hours, minutes] = time.split(':').map(Number)
  return hours * 60 + minutes
}

function formatTime(minutes) {
  return [Math.floor(minutes / 60), minutes % 60].map((part) => String(part).padStart(2, '0')).join(':')
}

export function ScheduleEditor(domain, entities, preferredEntity) {
  const el = document.createElement('section')
  el.className = 'schedule-editor'
  if (!entities.length) {
    el.textContent = t('schedule.no_entities')
    return el
  }

  const isLight = domain === 'light'
  el.innerHTML = `
    <form novalidate>
      <div class="schedule-control-panel">
        <div class="schedule-control">
          <div class="schedule-control-title">
            <label id="schedule-control-label" for="schedule-value-slider">${t(isLight ? 'light.brightness_ctrl' : 'hvac.temp_ctrl')}</label>
            <button type="button" class="schedule-device-open" aria-haspopup="dialog" aria-label="${escapeHtml(t('schedule.choose_device'))}" title="${escapeHtml(t('schedule.choose_device'))}">
              <span class="material-symbols-rounded" aria-hidden="true">${isLight ? 'lightbulb' : 'device_thermostat'}</span>
            </button>
          </div>
          <input id="schedule-value-slider" class="schedule-value-slider" type="range">
          <select class="schedule-power" aria-label="${t('schedule.power')}" hidden>
            <option value="100">${t('light.on')}</option>
            <option value="0">${t('light.off')}</option>
          </select>
        </div>
        <div class="schedule-toolbar" hidden>
          <div class="schedule-entries"></div>
        </div>
        <p role="status"></p>
      </div>
      <div class="hvac-schedule-grid" role="group" aria-label="${t('schedule.week')}">
        <span class="schedule-time-tooltip" aria-hidden="true" hidden></span>
        <div class="hvac-day-column">
          ${weekdays.map((_, index) => `<div class="hvac-day-row"><span>${t('days.' + index)}</span>${index === 0 ? `
            <button type="button" class="schedule-copy-monday" data-copy-monday aria-label="${escapeHtml(t('schedule.copy_monday'))}" title="${escapeHtml(t('schedule.copy_monday'))}">
              <span class="material-symbols-rounded" aria-hidden="true">content_copy</span>
            </button>` : ''}</div>`).join('')}
          <button class="schedule-trash" type="button" aria-label="${escapeHtml(t('schedule.remove'))}" title="${escapeHtml(t('schedule.remove'))}">
            <span class="schedule-trash-icon" aria-hidden="true"></span>
          </button>
        </div>
        <div class="hvac-timeline">
          <div class="hvac-timeline-scroll">
            ${weekdays.map((day, index) => `
              <div class="hvac-time-row" data-day="${day}">
                <button type="button" class="schedule-time-track" aria-label="${t('schedule.add')} · ${t('days.' + index)}"></button>
                <div class="schedule-markers"></div>
              </div>
            `).join('')}
            <div class="hvac-time-axis" aria-hidden="true">
              ${Array.from({ length: 24 }, (_, hour) => `<span>${String(hour).padStart(2, '0')}</span>`).join('')}
            </div>
          </div>
        </div>
        <button type="submit" class="schedule-save" hidden>${t('schedule.save')}</button>
      </div>
    </form>
    <dialog class="schedule-device-dialog" aria-labelledby="schedule-device-title">
      <div class="schedule-device-dialog-body">
      <h2 id="schedule-device-title">${t('schedule.choose_device')}</h2>
      <label>${t('schedule.device')} <select class="schedule-device"></select></label>
      <button type="button" class="schedule-device-close">${t('schedule.close')}</button>
      </div>
    </dialog>
  `
  const device = el.querySelector('.schedule-device')
  const deviceDialog = el.querySelector('.schedule-device-dialog')
  const deviceOpen = el.querySelector('.schedule-device-open')
  const form = el.querySelector('form')
  const entries = el.querySelector('.schedule-entries')
  const slider = el.querySelector('.schedule-value-slider')
  const power = el.querySelector('.schedule-power')
  const trash = el.querySelector('.schedule-trash')
  const grid = el.querySelector('.hvac-schedule-grid')
  const timeline = el.querySelector('.hvac-timeline')
  const timeTooltip = el.querySelector('.schedule-time-tooltip')
  const timelineRows = [...el.querySelectorAll('.hvac-time-row')]
  const status = el.querySelector('[role=status]')
  const copyMonday = el.querySelector('[data-copy-monday]')
  const save = el.querySelector('.schedule-save')
  for (const entity of entities) {
    const option = document.createElement('option')
    option.value = entity.entity_id
    option.textContent = entity.attributes?.friendly_name || entity.entity_id
    device.appendChild(option)
  }
  if (entities.some((entity) => entity.entity_id === preferredEntity)) device.value = preferredEntity

  let revision
  let dirty = false
  let loadedEntity = device.value
  let selectedRow
  let timelineEnabled = false
  let drag = null
  let busy = false

  function setDirty(value) {
    dirty = value
    save.hidden = !dirty
  }

  function scheduleEntity() {
    return entities.find((entity) => entity.entity_id === loadedEntity)
  }

  function deviceAttributes() {
    return scheduleEntity().attributes || {}
  }

  function supportsBrightness(attributes) {
    return attributes.supported_color_modes?.some((mode) => mode !== 'onoff') || attributes.brightness != null
  }

  function activeControl() {
    return slider.hidden ? power : slider
  }

  function setDeviceControl() {
    const attributes = deviceAttributes()
    slider.hidden = isLight && !supportsBrightness(attributes)
    power.hidden = !slider.hidden
    slider.min = isLight ? 0 : (displayTemperature(attributes.min_temp) ?? displayTemperature(10, '°C'))
    slider.max = isLight ? 100 : (displayTemperature(attributes.max_temp) ?? displayTemperature(32, '°C'))
    slider.step = isLight ? '1' : '0.1'
    slider.value = isLight ? 50 : (displayTemperature(attributes.temperature ?? attributes.current_temperature) ?? '')
    power.value = '100'
  }

  function setControls(loading, ready) {
    busy = loading
    timelineEnabled = !busy && ready
    if (!timelineEnabled) finishDrag(false)
    device.disabled = busy
    deviceOpen.disabled = busy
    copyMonday.disabled = busy || !ready
    save.disabled = busy || !ready
    slider.disabled = !timelineEnabled
    power.disabled = !timelineEnabled
    trash.disabled = !timelineEnabled || !selectedRow
    entries.querySelectorAll('select, input, button').forEach((control) => {
      control.disabled = busy || !ready
    })
    timelineRows.forEach((row) => {
      row.querySelectorAll('button').forEach((button) => { button.disabled = !timelineEnabled })
    })
  }

  function selectRow(row) {
    selectedRow = row
    trash.disabled = !timelineEnabled || !row
    for (const entry of entries.children) entry.hidden = entry !== selectedRow
    for (const marker of el.querySelectorAll('.schedule-temp-dot')) {
      const active = marker === row?.marker
      marker.classList.toggle('active', active)
      marker.setAttribute('aria-pressed', String(active))
    }
    const field = row?.querySelector('[name=value]')
    if (field?.value !== undefined && field.value !== '') activeControl().value = field.value
  }

  function updateMarker(row) {
    const day = row.querySelector('[name=day]').value
    const time = row.querySelector('[name=time]').value
    const value = row.querySelector('[name=value]').value
    const timeline = timelineRows[weekdays.indexOf(day)]
    const marker = row.marker
    marker.hidden = !time
    marker.style.left = (timeInMinutes(time) / minutesPerDay) * 100 + '%'
    marker.textContent = value === '' ? '–' : isLight ? brightnessLabel(value) : value + '°'
    marker.title = `${t('days.' + weekdays.indexOf(day))} ${time} · ${marker.textContent}`
    marker.setAttribute('aria-label', marker.title)
    if (marker.parentElement !== timeline.querySelector('.schedule-markers')) {
      timeline.querySelector('.schedule-markers').appendChild(marker)
    }
  }

  function brightnessLabel(value) {
    if (Number(value) === 0) return t('light.off')
    if (Number(value) === 100) return t('light.on')
    return value + '%'
  }

  function rowAtTime(day, time, ignoredRow) {
    return [...entries.children].find((row) => row !== ignoredRow &&
      row.querySelector('[name=day]').value === day && row.querySelector('[name=time]').value === time)
  }

  function showDragTime() {
    const bounds = drag.track.getBoundingClientRect()
    const minute = Math.round((drag.x - drag.offset - bounds.left) / bounds.width * minutesPerDay)
    drag.time = formatTime(Math.max(0, Math.min(minutesPerDay - 1, minute)))
    drag.row.marker.style.left = (timeInMinutes(drag.time) / minutesPerDay) * 100 + '%'

    const gridBounds = grid.getBoundingClientRect()
    const markerBounds = drag.row.marker.getBoundingClientRect()
    const visible = timeline.getBoundingClientRect()
    const scale = gridBounds.width / grid.offsetWidth
    const center = Math.max(visible.left, Math.min(visible.right, markerBounds.left + markerBounds.width / 2))
    timeTooltip.textContent = drag.time
    timeTooltip.hidden = false
    const halfWidth = timeTooltip.offsetWidth / 2
    const x = (center - gridBounds.left) / scale
    timeTooltip.style.left = Math.max(halfWidth, Math.min(grid.offsetWidth - halfWidth, x)) + 'px'
    timeTooltip.style.top = (markerBounds.top - gridBounds.top) / scale + 'px'
  }

  function dragFrame(now) {
    if (!el.isConnected) {
      finishDrag(false)
      return
    }
    const visible = timeline.getBoundingClientRect()
    const edge = Math.min(56, visible.width / 4)
    const direction = drag.x < visible.left + edge ? (drag.x - visible.left - edge) / edge
      : drag.x > visible.right - edge ? (drag.x - visible.right + edge) / edge : 0
    const elapsed = Math.min(32, now - (drag.lastFrame ?? now))
    if (direction) {
      const previous = timeline.scrollLeft
      timeline.scrollLeft += Math.max(-1, Math.min(1, direction)) * elapsed * 0.7
      if (timeline.scrollLeft !== previous) showDragTime()
    }
    drag.lastFrame = now
    drag.frame = requestAnimationFrame(dragFrame)
  }

  function finishDrag(commit) {
    if (!drag) return
    const { row, started, time, pointerId, frame } = drag
    drag = null
    const marker = row.marker
    if (marker.hasPointerCapture(pointerId)) marker.releasePointerCapture(pointerId)
    if (!started) return
    cancelAnimationFrame(frame)
    marker.classList.remove('dragging')
    timeTooltip.hidden = true
    const field = row.querySelector('[name=time]')
    if (commit && time !== field.value) {
      const day = row.querySelector('[name=day]').value
      if (rowAtTime(day, time, row)) {
        status.textContent = t('schedule.time_taken')
      } else {
        field.value = time
        setDirty(true)
        status.textContent = ''
      }
    }
    updateMarker(row)
  }

  function bindMarkerDrag(row) {
    const marker = row.marker
    marker.addEventListener('pointerdown', (event) => {
      if (!timelineEnabled || drag || !event.isPrimary || event.button !== 0) return
      const bounds = marker.getBoundingClientRect()
      const track = marker.closest('.hvac-time-row').querySelector('.schedule-time-track')
      marker.setPointerCapture(event.pointerId)
      drag = {
        row, track, pointerId: event.pointerId, startX: event.clientX, x: event.clientX,
        offset: event.clientX - bounds.left - bounds.width / 2,
      }
    })
    marker.addEventListener('pointermove', (event) => {
      if (drag?.pointerId !== event.pointerId) return
      drag.x = event.clientX
      if (!drag.started) {
        if (Math.abs(drag.x - drag.startX) < dragThreshold) return
        drag.started = true
        selectRow(row)
        marker.classList.add('dragging')
        drag.frame = requestAnimationFrame(dragFrame)
      }
      showDragTime()
    })
    marker.addEventListener('pointerup', (event) => {
      if (drag?.pointerId !== event.pointerId) return
      if (drag.started) {
        drag.x = event.clientX
        showDragTime()
      }
      finishDrag(true)
    })
    const cancel = (event) => {
      if (drag?.pointerId === event.pointerId) finishDrag(false)
    }
    marker.addEventListener('pointercancel', cancel)
    marker.addEventListener('lostpointercapture', cancel)
  }

  function replaceRows(points, selection) {
    finishDrag(false)
    entries.replaceChildren()
    timelineRows.forEach((row) => row.querySelector('.schedule-markers').replaceChildren())
    const rows = points.map(addRow)
    const index = selection ? points.findIndex(({ day, time }) => day === selection.day && time === selection.time) : -1
    selectRow(rows[index])
  }

  function addRow({ day, time, value }) {
    const attributes = deviceAttributes()
    const canDim = supportsBrightness(attributes)
    const row = document.createElement('div')
    row.className = 'schedule-entry'
    const dayOptions = weekdays.map((weekday, index) =>
      `<option value="${weekday}">${t('days.' + index)}</option>`).join('')
    const min = displayTemperature(attributes.min_temp)
    const max = displayTemperature(attributes.max_temp)

    let valueField
    if (!isLight) {
      valueField = `<label>${displayTemperatureUnit()} <input name="value" type="number" step="any"
        ${min == null ? '' : `min="${min}"`} ${max == null ? '' : `max="${max}"`} required></label>`
    } else if (canDim) {
      valueField = `<label>% <input name="value" type="number" min="0" max="100" step="1" required></label>`
    } else {
      valueField = `<label>${t('schedule.power')} <select name="value"><option value="100">${t('light.on')}</option><option value="0">${t('light.off')}</option></select></label>`
    }

    row.innerHTML = `
      <label>${t('schedule.day')} <select name="day">${dayOptions}</select></label>
      <label>${t('schedule.time')} <input name="time" type="time" required></label>
      ${valueField}
    `
    row.querySelector('[name=day]').value = day ?? weekdays[0]
    row.querySelector('[name=time]').value = time ?? ''
    const field = row.querySelector('[name=value]')
    const initial = value == null ? Number(activeControl().value) : isLight ? value : displayTemperature(value)
    field.value = isLight && !canDim ? (initial === 0 ? 0 : 100) : initial
    if (!isLight && value != null) {
      // Preserve a server setpoint exactly when only its day or time changes.
      field.dataset.native = String(value)
      field.dataset.display = field.value
    }
    row.marker = document.createElement('button')
    row.marker.type = 'button'
    row.marker.className = 'schedule-temp-dot'
    row.marker.disabled = !timelineEnabled
    row.marker.addEventListener('click', () => selectRow(row))
    bindMarkerDrag(row)
    entries.appendChild(row)
    updateMarker(row)
    return row
  }

  function pickTime(day, time, edit = false) {
    const existing = rowAtTime(day, time)
    if (!existing) setDirty(true)
    const row = existing || addRow({ day, time })
    selectRow(row)
    if (edit) row.querySelector('[name=time]').focus()
  }

  for (const timeline of timelineRows) {
    const track = timeline.querySelector('.schedule-time-track')
    track.addEventListener('click', (event) => {
      const bounds = track.getBoundingClientRect()
      const offset = event.detail ? (event.clientX - bounds.left) / bounds.width * minutesPerDay : 480
      const minutes = Math.max(0, Math.min(1425, Math.floor(offset / 15) * 15))
      pickTime(timeline.dataset.day, formatTime(minutes), !event.detail)
    })
  }

  async function load() {
    setControls(true, false)
    loadedEntity = device.value
    save.textContent = t(scheduleEntity().isDemo ? 'schedule.save_demo' : 'schedule.save')
    setDeviceControl()
    replaceRows([])
    status.textContent = t('schedule.loading')
    try {
      const schedule = await store.getSchedule(loadedEntity)
      revision = schedule.revision
      replaceRows(schedule.points)
      status.textContent = ''
      setDirty(false)
      setControls(false, true)
    } catch (error) {
      status.textContent = error.message
      setControls(false, false)
    }
  }

  function reload() {
    if (dirty && !window.confirm(t('schedule.discard'))) {
      device.value = loadedEntity
      return
    }
    setDirty(false)
    load()
  }

  device.addEventListener('change', () => {
    deviceDialog.close()
    reload()
  })
  deviceOpen.addEventListener('click', () => deviceDialog.showModal())
  el.querySelector('.schedule-device-close').addEventListener('click', () => deviceDialog.close())
  deviceDialog.addEventListener('click', (event) => {
    if (event.target === deviceDialog) deviceDialog.close()
  })
  trash.addEventListener('click', () => {
    if (!selectedRow) return
    finishDrag(false)
    selectedRow.marker.remove()
    selectedRow.remove()
    selectRow()
    setDirty(true)
  })
  function updateSelectedValue() {
    if (!selectedRow) return
    selectedRow.querySelector('[name=value]').value = activeControl().value
    updateMarker(selectedRow)
    setDirty(true)
  }
  slider.addEventListener('input', updateSelectedValue)
  power.addEventListener('input', updateSelectedValue)
  el.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !drag) return
    event.preventDefault()
    finishDrag(false)
  })
  copyMonday.addEventListener('click', () => {
    const copies = copyMondayToWorkweek(readPoints())
    const rows = copies.map(addRow)
    if (rows.length) {
      setDirty(true)
      selectRow(rows[0])
    }
    status.textContent = t(rows.length ? 'schedule.copied' : 'schedule.nothing_to_copy', { count: rows.length })
  })
  form.addEventListener('input', (event) => {
    const row = event.target.closest('.schedule-entry')
    if (!row) return
    setDirty(true)
    updateMarker(row)
    if (event.target.name === 'value' && event.target.value !== '') activeControl().value = event.target.value
  })
  form.addEventListener('invalid', (event) => {
    const row = event.target.closest('.schedule-entry')
    if (row && form.querySelector(':invalid') === event.target) selectRow(row)
  }, true)
  function readPoints() {
    const attributes = deviceAttributes()
    return Array.from(entries.children, (row) => {
      const field = row.querySelector('[name=value]')
      let value = Number(field.value)
      if (!isLight) {
        if (field.dataset.native != null && field.value === field.dataset.display) {
          value = Number(field.dataset.native)
        } else {
          value = nativeTemperature(value)
          const min = attributes.min_temp ?? -Infinity
          const max = attributes.max_temp ?? Infinity
          const step = attributes.target_temp_step || 0.1
          const base = Number.isFinite(min) ? min : 0
          value = Math.max(min, Math.min(max, base + Math.round((value - base) / step) * step))
          value = Math.round(value * 1000) / 1000
        }
      }
      return { day: row.querySelector('[name=day]').value, time: row.querySelector('[name=time]').value, value }
    })
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault()
    const points = readPoints()
    const selection = points[[...entries.children].indexOf(selectedRow)]
    setControls(true, true)
    try {
      const schedule = await store.saveSchedule(loadedEntity, points, revision)
      revision = schedule.revision
      replaceRows(schedule.points, selection)
      setDirty(false)
      status.textContent = t(scheduleEntity().isDemo ? 'schedule.saved_demo' : 'schedule.saved')
    } catch (error) {
      status.textContent = error.message
    } finally {
      setControls(false, true)
    }
  })
  el.canAutoReturn = () => !dirty && !drag && !busy && !deviceDialog.open
  el.cleanup = () => {
    if (deviceDialog.open) deviceDialog.close()
    finishDrag(false)
  }
  load()
  return el
}
