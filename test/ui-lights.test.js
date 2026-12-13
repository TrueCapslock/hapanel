import assert from 'node:assert/strict'
import { test } from 'node:test'
import { installDom, settle, mount, click, $, $$, layout } from './support/dom-env.js'
import { installFakeWebSocket } from './support/fake-websocket.js'

installDom()
// happy-dom has no `Option` constructor; the floor plan builds its <select> options with it.
globalThis.Option ??= function Option(text = '', value, defaultSelected = false, selected = false) {
  const option = document.createElement('option')
  option.textContent = text
  if (value !== undefined) option.value = value
  if (defaultSelected) option.defaultSelected = true
  if (selected) option.selected = true
  return option
}

const { store } = await import('../src/store.js')
const { LightsPage } = await import('../src/components/lights-page.js')
const { ApartmentBlueprint } = await import('../src/components/apartment-blueprint.js')
const { t: tr } = await import('../src/i18n.js')

const light = (id, state, attributes = {}) => ({ entity_id: id, state, attributes })
const dimmable = (id, state, brightness, name) => light(id, state, {
  friendly_name: name, supported_color_modes: ['brightness'], ...(state === 'on' ? { brightness } : {}),
})
const text = (element) => element?.textContent.replace(/\s+/g, ' ').trim()

function pointer(target, type, init = {}) {
  target.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, isPrimary: true, pointerId: 1, button: 0, ...init }))
}

// Connects the store to a scripted Home Assistant and records every call_service message.
async function connect(t, entities, extra = {}) {
  const calls = []
  const ws = installFakeWebSocket({
    get_states: entities,
    call_service: (message) => {
      calls.push({ domain: message.domain, service: message.service, data: message.service_data, entity: message.target.entity_id })
    },
    ...extra,
  })
  t.after(() => { store.disconnect(); ws.restore() })
  await store.connect('https://ha.example:8123', 'token')
  await settle()
  return calls
}

function openPage(t) {
  const page = mount(LightsPage())
  t.after(() => page._cleanup())
  return page
}

const roomNames = (page) => $$(page, '.lights-room-list .entity-row').map(text)
const slideNames = (page) => $$(page, '.lc-slide .lc-room').map(text)
const activeRoom = (page) => text($(page, '.lights-room-list .entity-row.active'))
const tab = (page, view) => $(page, `[data-lights-view="${view}"]`)

test('the list shows only the configured rooms, and lights in no room come last under Other lights', async (t) => {
  store.setRooms([
    { name: 'Stue', entityIds: { 'light.sofa': {}, 'light.tak': {} } },
    { name: 'Kjøkken', entityIds: {} },
  ])
  await connect(t, [
    dimmable('light.tak', 'off', 0, 'Taklampe'),
    dimmable('light.sofa', 'on', 128, 'Sofalampe'),
    dimmable('light.desk', 'off', 0, 'Desk'),
    dimmable('light.living_room_ceiling', 'off', 0, 'Ceiling'),
    dimmable('light.hall', 'off', 0, 'Hall'),
    dimmable('light.benk', 'on', 255, 'Benk'),
  ], {
    'config/area_registry/list': [{ area_id: 'office', name: 'Office' }, { area_id: 'kitchen', name: ' kjøkken ' }],
    'config/entity_registry/list': [{ entity_id: 'light.desk', area_id: 'office' }, { entity_id: 'light.benk', area_id: 'kitchen' }],
  })

  const page = openPage(t)
  assert.deepEqual(roomNames(page), ['Stue', 'Kjøkken', tr('light.other_lights')], 'no extra rows for areas or entity ids')
  assert.equal(activeRoom(page), 'Stue', 'the first room is selected')
  assert.deepEqual(slideNames(page), ['Sofalampe', 'Taklampe'], 'lights follow the order of the room settings')
  assert.equal($$(page, '.lc-nav-dots span').length, 2)
  assert.equal($(page, '.empty-state'), null)

  click($(page, '[data-room="Kjøkken"]'))
  assert.deepEqual(slideNames(page), ['Benk'], 'a light whose Home Assistant area has the room\'s name is in that room')
  click($$(page, '[data-room]').at(-1))
  assert.deepEqual(slideNames(page).sort(), ['Ceiling', 'Desk', 'Hall'], 'the rest are under Other lights')
})

test('every light is in a configured room when all have one, so there is no Other lights row', async (t) => {
  store.setRooms([{ name: 'Gang', entityIds: { 'light.gang': {} } }])
  await connect(t, [dimmable('light.gang', 'off', 0, 'Gang')])
  const page = openPage(t)
  assert.deepEqual(roomNames(page), ['Gang'])
})

test('a light removed from the floor plan is not listed, even under its area or Other lights', async (t) => {
  store.setRooms([{ name: 'Stue', entityIds: { 'light.tak': {}, 'light.sofa': { hidden: true }, 'light.borte': { hidden: true } } }])
  assert.deepEqual(store.rooms[0].entityIds['light.sofa'], { hidden: true }, 'the mark is kept when settings are saved')
  await connect(t, [
    dimmable('light.tak', 'off', 0, 'Taklampe'),
    dimmable('light.sofa', 'off', 0, 'Sofalampe'),
    dimmable('light.borte', 'off', 0, 'Borte'),
  ], {
    'config/area_registry/list': [{ area_id: 'stue', name: 'Stue' }],
    'config/entity_registry/list': [{ entity_id: 'light.sofa', area_id: 'stue' }],
  })
  const page = openPage(t)
  assert.deepEqual(roomNames(page), ['Stue'], 'no Other lights row for hidden lights')
  assert.deepEqual(slideNames(page), ['Taklampe'])

  store.setRooms([{ name: 'Stue', entityIds: { 'light.tak': {}, 'light.sofa': { x: 20, y: 30 }, 'light.borte': { hidden: true } } }])
  await settle()
  assert.deepEqual(slideNames(page), ['Taklampe', 'Sofalampe'], 'placing it again brings it back')
})

test('choosing a room shows its lights and an empty room shows no control', async (t) => {
  store.setRooms([
    { name: 'Gang', entityIds: { 'light.gang': {} } },
    { name: 'Bod', entityIds: {} },
  ])
  await connect(t, [dimmable('light.gang', 'off', 0, 'Gang'), dimmable('light.bad_speil', 'on', 255, 'Speil')])
  const page = openPage(t)
  assert.equal(activeRoom(page), 'Gang')

  assert.deepEqual(roomNames(page), ['Gang', 'Bod', tr('light.other_lights')])
  click($$(page, '[data-room]').at(-1))
  assert.equal(activeRoom(page), tr('light.other_lights'))
  assert.deepEqual(slideNames(page), ['Speil'])
  assert.equal($(page, '.lc-nav'), null, 'a single light needs no carousel navigation')

  click($(page, '[data-room="Bod"]'))
  assert.equal(activeRoom(page), 'Bod')
  assert.equal($(page, '.lc-carousel'), null)
})

test('without any lights the list shows an empty state', async (t) => {
  store.setRooms([{ name: 'Tomt', entityIds: {} }])
  await connect(t, [])
  const page = openPage(t)
  assert.equal(text($(page, '.empty-state')), tr('light.no_lights'), 'an empty state is shown')
  assert.notEqual(tr('light.no_lights'), 'light.no_lights', 'the text is translated, not a raw key')
  assert.equal($(page, '.lc-carousel'), null)
  assert.ok($(page, '.lights-tabs'), 'the view tabs are still available')
})

test('a dimmable light shows its brightness and the dial, labels and centre send the right commands', async (t) => {
  store.setRooms([{ name: 'Dim', entityIds: { 'light.dim': {} } }])
  const calls = await connect(t, [dimmable('light.dim', 'on', 128, 'Lesing')])
  const page = openPage(t)

  const card = $(page, '.light-card')
  assert.ok(card.classList.contains('on'))
  assert.equal(text($(card, '.lc-pct')), '50%')
  assert.equal(card.style.getPropertyValue('--pct'), '50')
  assert.deepEqual($$(card, '.lc-dots span').map((dot) => dot.className), ['active', 'active', 'active', ''])
  assert.equal($(card, '.lc-dial').getAttribute('aria-label'), 'Toggle Lesing')

  click($(card, '.lc-dial'))
  click($(card, '.lc-off-label'))
  assert.equal(text($(card, '.lc-pct')), 'Off')
  click($(card, '.lc-on-label'))
  assert.equal(text($(card, '.lc-pct')), '100%')
  click($(card, '.lc-center'))
  await settle()

  assert.deepEqual(calls, [
    { domain: 'light', service: 'turn_off', data: {}, entity: 'light.dim' },
    { domain: 'light', service: 'turn_off', data: {}, entity: 'light.dim' },
    { domain: 'light', service: 'turn_on', data: { brightness: 255 }, entity: 'light.dim' },
    { domain: 'light', service: 'turn_on', data: { brightness: 255 }, entity: 'light.dim' },
  ], 'clicking the centre does not also toggle the light')
})

test('an off dimmable light turns on from the dial and the centre restores full brightness', async (t) => {
  store.setRooms([{ name: 'Av', entityIds: { 'light.av': {} } }])
  const calls = await connect(t, [dimmable('light.av', 'off', 0, 'Nattlys')])
  const page = openPage(t)
  const card = $(page, '.light-card')
  assert.ok(!card.classList.contains('on'))
  assert.ok(!card.classList.contains('toggle-only'), 'colour modes say the light can dim while off')
  assert.equal(text($(card, '.lc-pct')), 'Off')

  click($(card, '.lc-dial'))
  click($(card, '.lc-center'))
  await settle()
  assert.deepEqual(calls, [
    { domain: 'light', service: 'turn_on', data: {}, entity: 'light.av' },
    { domain: 'light', service: 'turn_on', data: { brightness: 255 }, entity: 'light.av' },
  ])
  assert.equal(text($(card, '.lc-pct')), '100%')
})

test('a light at its lowest brightness shows 1 % and the centre keeps it there', async (t) => {
  store.setRooms([{ name: 'Lav', entityIds: { 'light.lav': {} } }])
  const calls = await connect(t, [dimmable('light.lav', 'on', 1, 'Nattlys')])
  const page = openPage(t)
  const card = $(page, '.light-card')
  assert.equal(text($(card, '.lc-pct')), '1%')
  assert.deepEqual($$(card, '.lc-dots span').map((dot) => dot.className), ['active', '', '', ''])
  click($(card, '.lc-center'))
  await settle()
  assert.deepEqual(calls, [{ domain: 'light', service: 'turn_on', data: { brightness: 3 }, entity: 'light.lav' }],
    'the centre does not jump to full brightness')
})

test('an on light without a brightness value counts as full', async (t) => {
  store.setRooms([{ name: 'Full', entityIds: { 'light.full': {} } }])
  await connect(t, [light('light.full', 'on', { friendly_name: 'Full', supported_color_modes: ['brightness'], brightness: 0 })])
  const page = openPage(t)
  assert.equal(text($(page, '.lc-pct')), '1%', 'brightness 0 on a light that is on still reads as on')
})

test('closing the page in the middle of a dial drag stops the drag', async (t) => {
  store.setRooms([{ name: 'Lukk', entityIds: { 'light.lukk': {} } }])
  const calls = await connect(t, [dimmable('light.lukk', 'on', 255, 'Stue')])
  const page = openPage(t)
  const dial = layout($(page, '.lc-dial'), { left: 0, top: 0, width: 200, height: 200 })
  pointer(dial, 'pointerdown', { clientX: 100, clientY: 0 })
  pointer(document, 'pointermove', { clientX: 100, clientY: 0 })
  assert.equal(window._lightsDragCount, 1)

  page._cleanup()
  assert.equal(window._lightsDragCount, 0, 'other pages are not blocked from re-rendering')
  pointer(document, 'pointermove', { clientX: 200, clientY: 100 })
  pointer(document, 'pointerup', { clientX: 200, clientY: 100 })
  await settle()
  assert.deepEqual(calls, [], 'nothing is sent after the page closed')
  assert.equal(window._lightsDragCount, 0)
})

test('dragging the dial sets brightness from the pointer angle and holds re-renders until release', async (t) => {
  store.setRooms([{ name: 'Drag', entityIds: { 'light.drag': {} } }])
  const calls = await connect(t, [dimmable('light.drag', 'on', 255, 'Stue')])
  const page = openPage(t)
  const dial = layout($(page, '.lc-dial'), { left: 0, top: 0, width: 200, height: 200 })

  pointer(dial, 'pointerdown', { clientX: 100, clientY: 0 })
  pointer(document, 'pointermove', { clientX: 100, clientY: 0 })
  assert.equal(text($(page, '.lc-pct')), '50%', 'straight up is half way round the dial')

  store.updateEntity('light.drag', dimmable('light.drag', 'on', 26, 'Stue'))
  await settle()
  assert.equal($(page, '.lc-dial'), dial, 'the card is not rebuilt mid-drag')

  pointer(document, 'pointerup', { clientX: 200, clientY: 100 })
  assert.equal(text($(page, '.lc-pct')), '83%')
  click(dial)
  await settle()
  assert.deepEqual(calls, [{ domain: 'light', service: 'turn_on', data: { brightness: 212 }, entity: 'light.drag' }],
    'the click that ends a drag does not toggle the light')
  assert.equal(window._lightsDragCount, 0)

  store.updateEntity('light.drag', dimmable('light.drag', 'on', 26, 'Stue'))
  await settle()
  assert.equal(text($(page, '.lc-pct')), '10%', 'updates resume after the drag')
})

test('a light without dimming is a toggle button that turns it on and off', async (t) => {
  store.setRooms([{ name: 'Bryter', entityIds: { 'light.av_paa': {}, 'light.paa': {} } }])
  const calls = await connect(t, [
    light('light.av_paa', 'off', { friendly_name: 'Vegglampe', supported_color_modes: ['onoff'] }),
    light('light.paa', 'on', { friendly_name: 'Lysrør' }),
  ])
  const page = openPage(t)
  const [off, on] = $$(page, '.light-card')
  assert.ok(off.classList.contains('toggle-only'))
  assert.ok(on.classList.contains('toggle-only'), 'an on light without brightness cannot dim')
  assert.equal(text($(off, '.lc-toggle-label')), 'Off')
  assert.equal(text($(on, '.lc-toggle-label')), 'On')
  assert.ok($(on, '.lc-toggle').classList.contains('on'))
  assert.equal($(off, '.lc-toggle').getAttribute('aria-label'), 'Toggle Vegglampe')

  click($(off, '.lc-toggle'))
  click($(on, '.lc-toggle'))
  await settle()
  assert.deepEqual(calls.map(({ service, entity }) => [service, entity]), [['turn_on', 'light.av_paa'], ['turn_off', 'light.paa']])
})

test('the carousel moves between lights with buttons, dots and horizontal swipes', async (t) => {
  store.setRooms([{ name: 'Karusell', entityIds: { 'light.k1': {}, 'light.k2': {}, 'light.k3': {} } }])
  await connect(t, ['light.k1', 'light.k2', 'light.k3'].map((id) => dimmable(id, 'off', 0, id)))
  const page = openPage(t)
  const track = $(page, '.lc-carousel')
  const activeDot = () => $$(page, '.lc-nav-dots span').findIndex((dot) => dot.classList.contains('active'))
  assert.equal(activeDot(), 0)
  assert.equal($(page, '.lc-nav-prev').getAttribute('aria-label'), tr('light.previous'))
  assert.equal($(page, '.lc-nav-next').getAttribute('aria-label'), tr('light.next'))
  assert.match(track.style.transform, /translateX\(calc\(-0%/)

  click($(page, '.lc-nav-next'))
  assert.equal(activeDot(), 1)
  assert.match(track.style.transform, /-100%/)
  click($(page, '.lc-nav-prev'))
  click($(page, '.lc-nav-prev'))
  assert.equal(activeDot(), 2, 'previous wraps to the last light')
  click($$(page, '.lc-nav-dots span')[0])
  assert.equal(activeDot(), 0)

  const slide = $(page, '.lc-room')
  pointer(slide, 'pointerdown', { clientX: 300, clientY: 100 })
  pointer(slide, 'pointermove', { clientX: 220, clientY: 105 })
  assert.ok(track.classList.contains('dragging'), 'the track follows the finger')
  pointer(slide, 'pointerup', { clientX: 220, clientY: 105 })
  assert.equal(activeDot(), 1, 'swiping left shows the next light')
  assert.ok(!track.classList.contains('dragging'))

  pointer(slide, 'pointerdown', { clientX: 300, clientY: 100 })
  pointer(slide, 'pointerup', { clientX: 280, clientY: 100 })
  assert.equal(activeDot(), 1, 'a short movement is not a swipe')

  pointer(slide, 'pointerdown', { clientX: 100, clientY: 100 })
  pointer(slide, 'pointerup', { clientX: 300, clientY: 100 })
  assert.equal(activeDot(), 0, 'swiping right shows the previous light')

  pointer($(page, '.lc-nav'), 'pointerdown', { clientX: 300, clientY: 100 })
  pointer($(page, '.lc-nav'), 'pointerup', { clientX: 100, clientY: 100 })
  assert.equal(activeDot(), 0, 'gestures that start on the navigation are not swipes')
})

test('the store update re-renders the list with the new brightness and removed lights', async (t) => {
  store.setRooms([{ name: 'Live', entityIds: { 'light.live': {}, 'light.borte': {} } }])
  await connect(t, [dimmable('light.live', 'off', 0, 'Live'), dimmable('light.borte', 'off', 0, 'Borte')])
  const page = openPage(t)
  assert.deepEqual(slideNames(page), ['Live', 'Borte'])

  store.updateEntity('light.live', dimmable('light.live', 'on', 64, 'Live'))
  store.updateEntity('light.borte', null)
  await settle()
  assert.deepEqual(slideNames(page), ['Live'])
  assert.equal(text($(page, '.lc-pct')), '25%')
  assert.ok($(page, '.light-card').classList.contains('on'))
})

test('scenes are listed and activated, with an empty state when there are none', async (t) => {
  store.setRooms([{ name: 'Scener', entityIds: {} }])
  const calls = await connect(t, [
    { entity_id: 'scene.kino', state: 'scening', attributes: { friendly_name: 'Kino' } },
    { entity_id: 'scene.morgen', state: 'scening', attributes: {} },
  ])
  const page = openPage(t)
  click(tab(page, 'scenes'))
  assert.deepEqual($$(page, '.scene-btn-name').map(text), ['Kino', 'morgen'])
  assert.ok(tab(page, 'scenes').classList.contains('active'))

  click($$(page, '.scene-btn')[1])
  await settle()
  assert.deepEqual(calls, [{ domain: 'scene', service: 'turn_on', data: {}, entity: 'scene.morgen' }])

  store.updateEntity('scene.kino', null)
  store.updateEntity('scene.morgen', null)
  await settle()
  assert.equal(text($(page, '.scenes-page .empty-state')), 'No scenes')

  click(tab(page, 'list'))
  assert.ok($(page, '.lights-room-list'))
})

test('scenes are grouped by area with activities first, get a look from their name and show the last one as active', async (t) => {
  store.setRooms([{ name: 'Spisebord', entityIds: {} }, { name: 'Spisestue', entityIds: {} }])
  const scene = (id, name, state = 'unknown') => ({ entity_id: `scene.${id}`, state, attributes: { friendly_name: name } })
  await connect(t, [
    scene('kontor_lese', 'Lese'),
    scene('spisestue_sterkt', 'Spisestue Sterkt', '2026-12-13T17:00:00Z'),
    scene('spisestue_dempet', 'Spisestue Dempet', '2026-12-13T18:30:00Z'),
    scene('film', 'Se på film'),
    scene('bord_natt', 'Nattlys', '2026-12-13T08:00:00Z'),
    scene('hills', 'Rolling hills'),
  ], {
    'config/area_registry/list': [{ area_id: 'stue', name: 'Spisestue' }, { area_id: 'bord', name: 'Spisebord' }, { area_id: 'kontor', name: 'Kontor' }],
    'config/entity_registry/list': [
      { entity_id: 'scene.kontor_lese', area_id: 'kontor' },
      { entity_id: 'scene.hills', area_id: 'kontor' },
      { entity_id: 'scene.spisestue_sterkt', area_id: 'stue' },
      { entity_id: 'scene.spisestue_dempet', area_id: 'stue' },
      { entity_id: 'scene.bord_natt', area_id: 'bord' },
    ],
  })
  const page = openPage(t)
  click(tab(page, 'scenes'))
  const groups = $$(page, '.scene-group').map((group) => [
    text($(group, 'h3')), text($(group, '.scene-group-title span')), $$(group, '.scene-btn-name').map(text),
  ])
  assert.deepEqual(groups, [
    [tr('scenes.activities'), tr('scenes.one'), ['Se på film']],
    ['Spisebord', tr('scenes.one'), ['Nattlys']],
    ['Spisestue', tr('scenes.count', { count: 2 }), ['Sterkt', 'Dempet']],
    ['Kontor', tr('scenes.count', { count: 2 }), ['Lese', 'Rolling hills']],
  ], 'activities first, then the room order from Settings, then other areas; the area name is left out of scene names')

  const icon = (name) => text($(page, `.scene-btn[data-entity="scene.${name}"] .scene-btn-icon`))
  assert.deepEqual(['film', 'spisestue_sterkt', 'spisestue_dempet', 'bord_natt', 'kontor_lese', 'hills'].map(icon),
    ['movie', 'light_mode', 'brightness_medium', 'bedtime', 'menu_book', 'landscape'])

  const active = $$(page, '.scene-btn.active')
  assert.equal(active.length, 1, 'only the scene turned on last is active')
  assert.equal(active[0].dataset.entity, 'scene.spisestue_dempet')
  assert.equal(active[0].getAttribute('aria-current'), 'true')
  assert.equal(text($(active[0], '.scene-btn-badge')), tr('scenes.active'))

  store.updateEntity('scene.hills', scene('hills', 'Rolling hills', '2026-12-13T19:00:00Z'))
  await settle()
  assert.equal($(page, '.scene-btn.active').dataset.entity, 'scene.hills', 'turning on another scene moves the mark')
})

test('the blueprint view shows positioned lights, toggles them and refreshes in place', async (t) => {
  store.setRooms([{ name: 'Plan', entityIds: { 'light.plan': { x: 20, y: 30 }, 'switch.annet': { x: 5, y: 5 } } }])
  const calls = await connect(t, [dimmable('light.plan', 'on', 255, 'Plan')])
  const page = openPage(t)
  click(tab(page, 'blueprint'))
  const blueprint = $(page, '.lights-frame .apartment-blueprint')
  assert.ok(blueprint)
  assert.ok(tab(page, 'blueprint').classList.contains('active'))
  const [marker, ...others] = $$(page, '.bp-overlay-marker')
  assert.equal(others.length, 0, 'only lights get markers')
  assert.equal(marker.style.left, '20%')
  assert.equal(marker.style.top, '30%')
  assert.ok(marker.classList.contains('on'))

  click(marker)
  await settle()
  assert.deepEqual(calls, [{ domain: 'light', service: 'turn_off', data: {}, entity: 'light.plan' }])

  store.updateEntity('light.plan', dimmable('light.plan', 'off', 0, 'Plan'))
  await settle()
  assert.equal($(page, '.apartment-blueprint'), blueprint, 'the floor plan is refreshed, not rebuilt')
  assert.ok(!$(page, '.bp-overlay-marker').classList.contains('on'))

  click(tab(page, 'list'))
  assert.equal($(page, '.apartment-blueprint'), null)
  assert.ok($(page, '.lights-room-list'))
})

test('the schedule view mounts the schedule editor and the list tab leaves it', async (t) => {
  store.setRooms([{ name: 'Plan', entityIds: { 'light.plan': {} } }])
  await connect(t, [dimmable('light.plan', 'off', 0, 'Plan')])
  const page = openPage(t)
  click(tab(page, 'schedule'))
  const editor = $(page, '.hvac-schedule-page .schedule-editor')
  assert.ok(editor, 'the schedule editor is shown')
  let cleaned = 0
  const cleanup = editor.cleanup
  editor.cleanup = () => { cleaned++; cleanup() }

  editor.canAutoReturn = () => false
  assert.equal(page._canAutoReturn(), false, 'unsaved schedule changes keep the panel on the page')
  editor.canAutoReturn = () => true
  assert.equal(page._canAutoReturn(), true)

  store.updateEntity('light.plan', dimmable('light.plan', 'on', 255, 'Plan'))
  await settle()
  assert.equal($(page, '.schedule-editor'), editor, 'store changes do not rebuild the editor')

  click(tab(page, 'list'))
  assert.equal(cleaned, 1)
  assert.equal($(page, '.schedule-editor'), null)
  assert.ok($(page, '.lights-room-list'))
})

test('commands without a Home Assistant connection show an offline toast', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  store.setRooms([{ name: 'Offline', entityIds: { 'light.offline': {} } }])
  store.updateEntity('light.offline', light('light.offline', 'off', { supported_color_modes: ['onoff'] }))
  t.after(() => store.updateEntity('light.offline', null))
  const page = openPage(t)
  click($(page, '.lc-toggle'))
  assert.equal(store.toast, 'Home Assistant is disconnected. The command was not sent.')
  t.mock.timers.tick(5000)
})

test('cleanup stops live updates and swipe handling', async (t) => {
  store.setRooms([{ name: 'Rydd', entityIds: { 'light.r1': {}, 'light.r2': {} } }])
  await connect(t, [dimmable('light.r1', 'off', 0, 'R1'), dimmable('light.r2', 'off', 0, 'R2')])
  const page = mount(LightsPage())
  const track = $(page, '.lc-carousel')
  page._cleanup()

  store.updateEntity('light.r1', dimmable('light.r1', 'on', 255, 'R1'))
  await settle()
  assert.equal($(page, '.lc-carousel'), track, 'the page no longer re-renders')
  assert.equal(text($(page, '.lc-pct')), 'Off')

  const slide = $(page, '.lc-room')
  pointer(slide, 'pointerdown', { clientX: 300, clientY: 100 })
  pointer(slide, 'pointerup', { clientX: 100, clientY: 100 })
  assert.equal($$(page, '.lc-nav-dots span')[0].classList.contains('active'), true, 'swipes are ignored')
})

// --- Floor plan (ApartmentBlueprint) ---

function openBlueprint(t, activate = () => {}) {
  const blueprint = mount(ApartmentBlueprint('light', activate))
  const image = layout($(blueprint, '.blueprint-image-wrap'), { left: 0, top: 0, width: 400, height: 200 })
  const markers = () => $$(blueprint, '.bp-overlay-marker')
  const marker = (id) => $(blueprint, `.bp-overlay-marker[data-entity="${id}"]`)
  return { blueprint, image, markers, marker, edit: $(blueprint, '.blueprint-edit'), room: $(blueprint, '.blueprint-room'), device: $(blueprint, '.blueprint-device') }
}

test('the floor plan places markers from room positions and marks missing devices', async (t) => {
  store.setRooms([
    { name: 'A', entityIds: { 'light.a': { x: 10, y: 80 }, 'light.ingen': { x: 1, y: 2 }, 'light.uten': {} } },
    { name: 'B', entityIds: { 'light.a': { x: 90, y: 90 }, 'light.b': { x: 40 } } },
  ])
  await connect(t, [dimmable('light.a', 'on', 255, 'Lampe A'), dimmable('light.b', 'off', 0, 'Lampe B'), dimmable('light.uten', 'off', 0)])
  const activated = []
  const { blueprint, markers, marker } = openBlueprint(t, (id) => activated.push(id))

  assert.equal(blueprint.getAttribute('aria-label'), 'Floor plan')
  assert.deepEqual(markers().map((m) => m.dataset.entity), ['light.a', 'light.ingen', 'light.b'], 'devices without a position are not drawn')
  assert.deepEqual([marker('light.a').style.left, marker('light.a').style.top], ['10%', '80%'], 'the first room wins')
  assert.deepEqual([marker('light.b').style.left, marker('light.b').style.top], ['40%', '50%'], 'a missing coordinate is centred')
  assert.equal(marker('light.a').getAttribute('aria-label'), 'Lampe A')
  assert.ok(marker('light.a').classList.contains('on'))
  assert.equal(marker('light.ingen').disabled, true)
  assert.equal(text(marker('light.a')), 'lightbulb')

  click(marker('light.b'))
  assert.deepEqual(activated, ['light.b'])

  store.setRooms([{ name: 'A', entityIds: { 'light.b': { x: 60, y: 70 } } }])
  blueprint.refresh()
  assert.deepEqual(markers().map((m) => m.dataset.entity), ['light.b'], 'markers for removed positions disappear')
  assert.equal(marker('light.b').style.left, '60%')
})

test('edit mode shows device and room choices and blocks auto return', async (t) => {
  store.setRooms([
    { name: 'Stue', entityIds: { 'light.a': { x: 10, y: 10 } } },
    { name: 'Kontor', entityIds: { 'light.b': { x: 50, y: 50 } } },
  ])
  await connect(t, [dimmable('light.a', 'off', 0, 'Lampe A'), dimmable('light.b', 'off', 0, 'Lampe B')])
  const activated = []
  const { blueprint, edit, room, device, marker } = openBlueprint(t, (id) => activated.push(id))
  const options = $(blueprint, '.blueprint-options')
  assert.equal(options.hidden, true)
  assert.equal(blueprint.canAutoReturn(), true)
  assert.deepEqual([...device.options].map((o) => [o.value, o.textContent]), [['light.a', 'Lampe A'], ['light.b', 'Lampe B']])
  assert.deepEqual([...room.options].map((o) => [o.value, o.textContent]), [['0', 'Stue'], ['1', 'Kontor']])

  assert.equal(edit.getAttribute('aria-label'), 'Edit floor plan')
  assert.equal(text(edit), 'edit', 'a round button with a pencil icon')
  click(edit)
  assert.equal(edit.getAttribute('aria-pressed'), 'true')
  assert.equal(edit.getAttribute('aria-label'), 'Done')
  assert.equal(edit.title, 'Done')
  assert.equal(text(edit), 'check')
  assert.equal(options.hidden, false)
  assert.ok(blueprint.classList.contains('editing'))
  assert.equal(blueprint.canAutoReturn(), false)
  assert.ok(marker('light.a').classList.contains('selected'))

  click(marker('light.b'))
  assert.deepEqual(activated, [], 'markers are selected, not activated, while editing')
  assert.equal(device.value, 'light.b')
  assert.equal(room.value, '1', 'the room of the selected device is chosen')
  assert.ok(marker('light.b').classList.contains('selected'))
  assert.ok(!marker('light.a').classList.contains('selected'))

  device.value = 'light.a'
  device.dispatchEvent(new Event('change'))
  assert.equal(room.value, '0')

  click(edit)
  assert.equal(edit.getAttribute('aria-label'), 'Edit floor plan')
  assert.equal(text(edit), 'edit')
  assert.equal(options.hidden, true)
  assert.equal(blueprint.canAutoReturn(), true)
  assert.ok(!marker('light.a').classList.contains('selected'))
})

test('in edit mode a click on the plan moves the chosen device into the chosen room', async (t) => {
  store.setRooms([
    { name: 'Stue', entityIds: { 'light.a': { x: 10, y: 10 } } },
    { name: 'Kontor', entityIds: {} },
  ])
  await connect(t, [dimmable('light.a', 'off', 0, 'Lampe A'), dimmable('light.ny', 'off', 0, 'Ny')])
  const { image, edit, room, device, marker } = openBlueprint(t)

  click(image, { clientX: 100, clientY: 50 })
  assert.deepEqual(store.rooms[0].entityIds, { 'light.a': { x: 10, y: 10 } }, 'clicks outside edit mode change nothing')

  click(edit)
  room.value = '1'
  click(image, { clientX: 100, clientY: 50 })
  assert.deepEqual(store.rooms.map((r) => r.entityIds), [{}, { 'light.a': { x: 25, y: 25 } }])
  assert.deepEqual([marker('light.a').style.left, marker('light.a').style.top], ['25%', '25%'])
  assert.deepEqual(JSON.parse(localStorage.getItem('hapanel_settings')).rooms[1].entityIds, { 'light.a': { x: 25, y: 25 } },
    'positions are saved with the settings')

  device.value = 'light.ny'
  click($(image.closest('.apartment-blueprint'), '.blueprint-center'))
  assert.deepEqual(store.rooms[1].entityIds['light.ny'], { x: 50, y: 50 })
  assert.ok(marker('light.ny'), 'a placed device gets a marker')

  click(image, { clientX: 500, clientY: -20 })
  assert.deepEqual(store.rooms[1].entityIds['light.ny'], { x: 100, y: 0 }, 'positions are clamped to the plan')
})

test('dragging a marker in edit mode saves its new position and swallows the following click', async (t) => {
  store.setRooms([{ name: 'Stue', entityIds: { 'light.a': { x: 50, y: 50 }, 'light.b': { x: 10, y: 10 } } }])
  await connect(t, [dimmable('light.a', 'off', 0, 'A'), dimmable('light.b', 'off', 0, 'B')])
  const activated = []
  const { blueprint, image, edit, device, marker } = openBlueprint(t, (id) => activated.push(id))

  pointer(marker('light.a'), 'pointerdown', { clientX: 200, clientY: 100 })
  pointer(marker('light.a'), 'pointermove', { clientX: 300, clientY: 150 })
  pointer(marker('light.a'), 'pointerup', { clientX: 300, clientY: 150 })
  assert.equal(marker('light.a').style.left, '50%', 'markers cannot be dragged outside edit mode')

  click(edit)
  const a = marker('light.a')
  pointer(a, 'pointerdown', { clientX: 204, clientY: 102 })
  assert.equal(device.value, 'light.a', 'pressing a marker selects it')
  pointer(a, 'pointermove', { clientX: 206, clientY: 103 })
  assert.equal(a.style.left, '50%', 'tiny movements are ignored')
  pointer(a, 'pointermove', { clientX: 304, clientY: 152 })
  assert.deepEqual([a.style.left, a.style.top], ['75%', '75%'], 'the marker keeps its offset from the pointer')
  blueprint.refresh()
  assert.equal(a.style.left, '75%', 'a refresh does not move the marker mid-drag')
  pointer(a, 'pointerup', { clientX: 304, clientY: 152 })
  assert.deepEqual(store.rooms[0].entityIds['light.a'], { x: 75, y: 75 })

  click(image, { clientX: 320, clientY: 160 })
  assert.deepEqual(store.rooms[0].entityIds['light.a'], { x: 75, y: 75 }, 'the click that ends the drag does not place again')
  click(image, { clientX: 0, clientY: 0 })
  assert.deepEqual(store.rooms[0].entityIds['light.a'], { x: 0, y: 0 }, 'only the click right after the drag is swallowed')
  assert.deepEqual(activated, [])
})

test('a cancelled marker drag puts the marker back without saving', async (t) => {
  store.setRooms([{ name: 'Stue', entityIds: { 'light.a': { x: 50, y: 50 } } }])
  await connect(t, [dimmable('light.a', 'off', 0, 'A')])
  const { edit, marker } = openBlueprint(t)
  click(edit)
  const a = marker('light.a')
  pointer(a, 'pointerdown', { clientX: 200, clientY: 100 })
  pointer(a, 'pointermove', { clientX: 100, clientY: 20 })
  assert.equal(a.style.left, '25%')
  pointer(a, 'pointercancel', { clientX: 100, clientY: 20 })
  assert.deepEqual([a.style.left, a.style.top], ['50%', '50%'])
  assert.deepEqual(store.rooms[0].entityIds['light.a'], { x: 50, y: 50 })

  pointer(a, 'pointerdown', { clientX: 200, clientY: 100, button: 2 })
  pointer(a, 'pointermove', { clientX: 100, clientY: 20 })
  assert.equal(a.style.left, '50%', 'only the primary button drags')
})

test('arrow keys nudge the selected marker in edit mode', async (t) => {
  store.setRooms([{ name: 'Stue', entityIds: { 'light.a': { x: 50, y: 50 } } }])
  await connect(t, [dimmable('light.a', 'off', 0, 'A')])
  const { edit, marker } = openBlueprint(t)
  const key = (init) => marker('light.a').dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }))

  key({ key: 'ArrowRight' })
  assert.deepEqual(store.rooms[0].entityIds['light.a'], { x: 50, y: 50 }, 'keys do nothing outside edit mode')

  click(edit)
  key({ key: 'ArrowRight' })
  key({ key: 'ArrowUp', shiftKey: true })
  key({ key: 'Enter' })
  assert.deepEqual(store.rooms[0].entityIds['light.a'], { x: 51, y: 45 })
  assert.equal(marker('light.a').style.top, '45%')
})

test('a device can be removed from the floor plan with undo, and leaves the list', async (t) => {
  store.setRooms([{ name: 'Stue', entityIds: { 'light.a': { x: 10, y: 10 }, 'light.b': { x: 50, y: 50 }, 'light.c': {} } }])
  await connect(t, [dimmable('light.a', 'off', 0, 'Lampe A'), dimmable('light.b', 'off', 0, 'Lampe B'), dimmable('light.c', 'off', 0, 'Lampe C')])
  const { blueprint, edit, device, marker, markers } = openBlueprint(t)
  const remove = $(blueprint, '.blueprint-remove')
  click(edit)
  assert.equal(text(remove), tr('blueprint.remove'))

  click(marker('light.b'))
  assert.equal(remove.disabled, false)
  click(remove)
  assert.deepEqual(store.rooms[0].entityIds, { 'light.a': { x: 10, y: 10 }, 'light.b': { hidden: true }, 'light.c': {} }, 'the position goes and the light is hidden')
  assert.deepEqual(markers().map((m) => m.dataset.entity), ['light.a'])
  assert.equal(remove.disabled, true, 'a device that is not on the plan cannot be removed')
  assert.equal(store.toast, tr('blueprint.removed', { name: 'Lampe B' }))
  store.toastAction.run()
  assert.deepEqual(markers().map((m) => m.dataset.entity), ['light.a', 'light.b'], 'undo puts it back')
  assert.equal(marker('light.b').style.left, '50%')

  device.value = 'light.c'
  device.dispatchEvent(new Event('change'))
  assert.equal(remove.disabled, true)

  marker('light.a').dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true, cancelable: true }))
  assert.deepEqual(markers().map((m) => m.dataset.entity), ['light.b'], 'Delete removes the marker with the focus')
})

test('a device that is gone from Home Assistant can still be chosen and removed while editing', async (t) => {
  store.setRooms([{ name: 'Stue', entityIds: { 'light.a': { x: 10, y: 10 }, 'light.borte': { x: 30, y: 40 } } }])
  await connect(t, [dimmable('light.a', 'off', 0, 'Lampe A')])
  const { blueprint, image, edit, device, marker, markers } = openBlueprint(t)
  assert.equal(marker('light.borte').disabled, true, 'outside edit mode it cannot be pressed')
  assert.ok(marker('light.borte').classList.contains('missing'))

  click(edit)
  assert.equal(marker('light.borte').disabled, false)
  assert.deepEqual([...device.options].map((o) => o.textContent), ['Lampe A', tr('blueprint.missing', { id: 'light.borte' })])
  click(marker('light.borte'))
  assert.equal(device.value, 'light.borte')
  assert.equal($(blueprint, '.blueprint-center').disabled, true, 'it cannot be placed again')

  const pointer = (type, x, y) => image.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1, isPrimary: true, button: 0, clientX: x, clientY: y }))
  marker('light.borte').setPointerCapture = () => {}
  marker('light.borte').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 1, isPrimary: true, button: 0, clientX: 120, clientY: 80 }))
  pointer('pointermove', 300, 150)
  pointer('pointerup', 300, 150)
  assert.deepEqual(store.rooms[0].entityIds['light.borte'], { x: 30, y: 40 }, 'nor moved')

  click($(blueprint, '.blueprint-remove'))
  assert.deepEqual(markers().map((m) => m.dataset.entity), ['light.a'])
  assert.deepEqual([...device.options].map((o) => o.value), ['light.a'], 'once removed it leaves the device list')
})

test('without rooms the floor plan offers itself as a room and placing creates it', async (t) => {
  store.setRooms([])
  // Two devices: happy-dom leaves a select with a single replaced-in option unselected, unlike browsers.
  await connect(t, [dimmable('light.a', 'off', 0, 'A'), dimmable('light.b', 'off', 0, 'B')])
  const { blueprint, edit, room } = openBlueprint(t)
  const center = $(blueprint, '.blueprint-center')
  assert.deepEqual([...room.options].map((o) => o.textContent), ['Floor plan'])
  assert.equal(center.disabled, false)
  click(edit)
  click(center)
  assert.deepEqual(store.rooms, [{ name: 'Floor plan', entityIds: { 'light.a': { x: 50, y: 50 } } }])
})

test('the place button is disabled when there is no device to place', async (t) => {
  store.setRooms([{ name: 'Tomt', entityIds: {} }])
  await connect(t, [])
  const { blueprint } = openBlueprint(t)
  assert.equal($(blueprint, '.blueprint-center').disabled, true)
  assert.equal($(blueprint, '.blueprint-device').options.length, 0)
})

test('the lighting page keeps the panel on the page while the floor plan is being edited', async (t) => {
  store.setRooms([{ name: 'Auto', entityIds: { 'light.a': { x: 50, y: 50 } } }])
  await connect(t, [dimmable('light.a', 'off', 0, 'A')])
  const page = openPage(t)
  assert.equal(page._canAutoReturn(), true)
  click(tab(page, 'blueprint'))
  assert.equal(page._canAutoReturn(), true)
  click($(page, '.blueprint-edit'))
  assert.equal(page._canAutoReturn(), false)
  click($(page, '.blueprint-edit'))
  assert.equal(page._canAutoReturn(), true)
})
