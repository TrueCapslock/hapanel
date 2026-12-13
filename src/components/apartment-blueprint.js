import { temperatureLabel } from '../units.js'
import { store } from '../store.js'
import { t } from '../i18n.js'

const clamp = (value) => Math.max(0, Math.min(100, Math.round(value)))

export function ApartmentBlueprint(domain, activate) {
  const hvac = domain === 'climate'
  const el = document.createElement('section')
  el.className = 'apartment-blueprint'
  el.setAttribute('aria-label', t('blueprint.title'))
  el.innerHTML = `
    <div class="blueprint-toolbar">
      <button type="button" class="blueprint-edit" aria-pressed="false" aria-label="${t('blueprint.edit')}" title="${t('blueprint.edit')}"><span class="material-symbols-rounded" aria-hidden="true">edit</span></button>
      <div class="blueprint-options" hidden>
        <label>${t('schedule.device')} <select class="blueprint-device"></select></label>
        <label>${t('blueprint.room')} <select class="blueprint-room"></select></label>
        <button type="button" class="blueprint-center">${t('blueprint.place_center')}</button>
        <button type="button" class="blueprint-remove">${t('blueprint.remove')}</button>
        <span>${t('blueprint.hint')}</span>
      </div>
    </div>
    <div class="blueprint-canvas">
      <div class="blueprint-image-wrap">
        <img class="blueprint-image" src="./apartment-blueprint.png" alt="${t('blueprint.title')}" draggable="false">
      </div>
    </div>
  `
  const edit = el.querySelector('.blueprint-edit')
  const options = el.querySelector('.blueprint-options')
  const room = el.querySelector('.blueprint-room')
  const device = el.querySelector('.blueprint-device')
  const center = el.querySelector('.blueprint-center')
  const remove = el.querySelector('.blueprint-remove')
  const image = el.querySelector('.blueprint-image-wrap')
  const buttons = new Map()
  let editing = false
  let drag = null
  let suppressClick = false
  let roomOptions
  let deviceOptions

  function setOptions(select, items, active) {
    select.replaceChildren(...items.map(([value, label]) => new Option(label, value)))
    if (items.some(([value]) => value === active)) select.value = active
  }

  // A device that can be placed: shown by Home Assistant and not hidden.
  function known(id) {
    return !!id && store.getEntitiesByDomain(domain).some((entity) => entity.entity_id === id)
  }

  // A device is on the plan when its room entry has a position.
  function isPlaced(id) {
    return store.rooms.some((item) => {
      const point = item.entityIds[id]
      return point && (point.x != null || point.y != null)
    })
  }

  function selectDevice(id) {
    device.value = id
    const assigned = store.rooms.findIndex((item) => Object.hasOwn(item.entityIds, id))
    const area = store.rooms.findIndex((item) => item.name === store.getEntityArea(id))
    if (assigned !== -1 || area !== -1) room.value = String(assigned !== -1 ? assigned : area)
    for (const [entityId, marker] of buttons) marker.classList.toggle('selected', editing && entityId === id)
    center.disabled = !known(id)
    remove.disabled = !isPlaced(id)
  }

  function position(marker, x, y) {
    marker.style.left = x + '%'
    marker.style.top = y + '%'
  }

  function refresh() {
    if (drag) return
    const entities = store.getEntitiesByDomain(domain)
    const devices = entities.map((entity) => [entity.entity_id, entity.attributes?.friendly_name || entity.entity_id])
    // Devices still on the plan but gone from Home Assistant (or hidden) can be chosen, so they can be removed.
    for (const item of store.rooms) {
      for (const id of Object.keys(item.entityIds)) {
        if (id.startsWith(domain + '.') && isPlaced(id) && !devices.some(([known]) => known === id)) {
          devices.push([id, t('blueprint.missing', { id })])
        }
      }
    }
    const rooms = store.rooms.length ? store.rooms.map((item, index) => [String(index), item.name]) : [['0', t('blueprint.title')]]
    if (JSON.stringify(devices) !== deviceOptions) {
      deviceOptions = JSON.stringify(devices)
      setOptions(device, devices, device.value)
    }
    if (JSON.stringify(rooms) !== roomOptions) {
      roomOptions = JSON.stringify(rooms)
      setOptions(room, rooms, room.value)
    }
    center.disabled = !known(device.value)
    remove.disabled = !isPlaced(device.value)
    const configured = new Map()
    for (const item of store.rooms) {
      for (const [id, point] of Object.entries(item.entityIds)) {
        if (id.startsWith(domain + '.') && (point.x != null || point.y != null) && !configured.has(id)) {
          configured.set(id, point)
        }
      }
    }
    for (const [id, marker] of buttons) {
      if (configured.has(id)) continue
      marker.remove()
      buttons.delete(id)
    }
    for (const [id, point] of configured) {
      const entity = entities.find((candidate) => candidate.entity_id === id)
      let marker = buttons.get(id)
      if (!marker) {
        marker = document.createElement('button')
        marker.type = 'button'
        marker.className = 'bp-overlay-marker' + (hvac ? ' hvac' : '')
        marker.dataset.entity = id
        marker.innerHTML = `<span class="material-symbols-rounded" aria-hidden="true">${hvac ? 'device_thermostat' : 'lightbulb'}</span><small></small>`
        image.append(marker)
        buttons.set(id, marker)
      }
      // A missing device can still be selected while editing, to remove it.
      marker.disabled = !entity && !editing
      marker.classList.toggle('missing', !entity)
      marker.setAttribute('aria-label', entity?.attributes?.friendly_name || id)
      marker.classList.toggle('on', entity?.state === 'on')
      marker.classList.toggle('selected', editing && id === device.value)
      marker.querySelector('small').textContent = hvac
        ? temperatureLabel(entity?.attributes?.current_temperature ?? entity?.attributes?.temperature)
        : ''
      position(marker, point.x ?? 50, point.y ?? 50)
    }
  }

  function place(id, x, y) {
    if (!known(id)) return
    const index = Number(room.value)
    const rooms = store.rooms.map((item) => ({ ...item, entityIds: { ...item.entityIds } }))
    if (!rooms.length) rooms.push({ name: t('blueprint.title'), entityIds: {} })
    if (!rooms[index]) return
    for (const [i, item] of rooms.entries()) {
      if (i !== index) delete item.entityIds[id]
    }
    rooms[index].entityIds[id] = { x: clamp(x), y: clamp(y) }
    store.setRooms(rooms)
    refresh()
  }

  // Takes a device off the plan and out of the Lighting list. Placing it again brings it back.
  function unplace(id) {
    if (!isPlaced(id)) return
    const before = store.rooms
    const rooms = before.map((item) => {
      if (!Object.hasOwn(item.entityIds, id)) return item
      return { ...item, entityIds: { ...item.entityIds, [id]: { hidden: true } } }
    })
    store.setRooms(rooms)
    refresh()
    selectDevice(id)
    const name = store.getEntity(id)?.attributes?.friendly_name || id
    store.showToast(t('blueprint.removed', { name }), 6000, {
      label: t('settings.undo'),
      run: () => {
        store.setRooms(before)
        refresh()
      },
    })
  }

  function pointFromEvent(event) {
    const bounds = image.getBoundingClientRect()
    return {
      x: (event.clientX - bounds.left) / bounds.width * 100,
      y: (event.clientY - bounds.top) / bounds.height * 100,
    }
  }

  edit.addEventListener('click', () => {
    editing = !editing
    edit.setAttribute('aria-pressed', String(editing))
    const label = t(editing ? 'blueprint.done' : 'blueprint.edit')
    edit.setAttribute('aria-label', label)
    edit.title = label
    edit.firstElementChild.textContent = editing ? 'check' : 'edit'
    options.hidden = !editing
    el.classList.toggle('editing', editing)
    refresh()
    selectDevice(device.value)
  })
  device.addEventListener('change', () => selectDevice(device.value))
  center.addEventListener('click', () => place(device.value, 50, 50))
  remove.addEventListener('click', () => unplace(device.value))

  image.addEventListener('click', (event) => {
    if (suppressClick) {
      suppressClick = false
      return
    }
    const marker = event.target.closest('.bp-overlay-marker')
    if (marker) {
      if (editing) selectDevice(marker.dataset.entity)
      else activate(marker.dataset.entity)
    } else if (editing && device.value) {
      const point = pointFromEvent(event)
      place(device.value, point.x, point.y)
    }
  })
  image.addEventListener('pointerdown', (event) => {
    suppressClick = false
    const marker = event.target.closest('.bp-overlay-marker')
    if (!editing || !marker || marker.disabled || !event.isPrimary || event.button !== 0) return
    if (device.value !== marker.dataset.entity) selectDevice(marker.dataset.entity)
    marker.setPointerCapture(event.pointerId)
    const start = pointFromEvent(event)
    drag = {
      marker, id: event.pointerId, startX: event.clientX, startY: event.clientY,
      offsetX: parseFloat(marker.style.left) - start.x,
      offsetY: parseFloat(marker.style.top) - start.y,
    }
  })
  image.addEventListener('pointermove', (event) => {
    if (drag?.id !== event.pointerId) return
    if (!known(drag.marker.dataset.entity)) return // a missing device can be removed, not moved
    if (!drag.point && Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < 5) return
    const point = pointFromEvent(event)
    drag.point = { x: clamp(point.x + drag.offsetX), y: clamp(point.y + drag.offsetY) }
    position(drag.marker, drag.point.x, drag.point.y)
  })
  function finish(event, save) {
    if (drag?.id !== event.pointerId) return
    const { marker, point } = drag
    drag = null
    if (save && point) {
      suppressClick = true
      place(marker.dataset.entity, point.x, point.y)
    } else {
      refresh()
    }
  }
  image.addEventListener('pointerup', (event) => finish(event, true))
  image.addEventListener('pointercancel', (event) => finish(event, false))
  image.addEventListener('lostpointercapture', (event) => finish(event, false))
  image.addEventListener('keydown', (event) => {
    const marker = event.target.closest('.bp-overlay-marker')
    if (editing && marker && (event.key === 'Delete' || event.key === 'Backspace')) {
      event.preventDefault()
      unplace(marker.dataset.entity)
      return
    }
    const directions = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }
    const direction = directions[event.key]
    if (!editing || !marker || !direction) return
    event.preventDefault()
    selectDevice(marker.dataset.entity)
    const step = event.shiftKey ? 5 : 1
    place(marker.dataset.entity, parseFloat(marker.style.left) + step * direction[0], parseFloat(marker.style.top) + step * direction[1])
  })

  el.refresh = refresh
  el.canAutoReturn = () => !editing
  refresh()
  return el
}
