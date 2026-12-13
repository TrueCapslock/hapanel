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
const { ThermostatsPage } = await import('../src/components/thermostats-page.js')
const { t: tr } = await import('../src/i18n.js')

const demoId = 'climate.dummy_thermostat'
const text = (element) => element?.textContent.replace(/\s+/g, ' ').trim()
const climate = (id, state, attributes) => ({ entity_id: id, state, attributes })
const stue = (attributes = {}) => climate('climate.stue', 'heat_cool', {
  friendly_name: 'Stue', current_temperature: 20.5, temperature: 21, min_temp: 5, max_temp: 30, target_temp_step: 1,
  hvac_modes: ['off', 'heat', 'heat_cool'], hvac_action: 'heating', ...attributes,
})
const bad = () => climate('climate.bad', 'off', { friendly_name: 'Bad', current_temperature: null, temperature: 24, hvac_modes: [] })

function pointer(target, type, init = {}) {
  target.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, isPrimary: true, pointerId: 1, button: 0, ...init }))
}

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

// The chosen view is remembered across page instances, so every test returns to the list before cleaning up.
function openPage(t) {
  const page = mount(ThermostatsPage())
  t.after(() => {
    const list = $(page, '[data-hvac-view="list"]')
    if (list && !list.classList.contains('active')) click(list)
    page._cleanup()
  })
  return page
}

// The demo thermostat keeps its target and mode in the store; put them back for the next test.
async function resetDemo(t) {
  t.after(async () => {
    await store.callService('climate', 'set_temperature', { temperature: 22 }, demoId)
    await store.callService('climate', 'set_hvac_mode', { hvac_mode: 'auto' }, demoId)
    await settle()
  })
}

const rows = (page) => $$(page, '.hvac-list .entity-row').map(text)
const activeRow = (page) => text($(page, '.hvac-list .entity-row.active'))
const modeButtons = (page) => $$(page, '[data-mode]').map((btn) => [btn.dataset.mode, text(btn), btn.classList.contains('active')])
const setTemp = (page) => text($(page, '.hvac-set-temp'))
const tab = (page, view) => $(page, `[data-hvac-view="${view}"]`)
const dialOf = (page) => layout($(page, '.hvac-dial'), { left: 0, top: 0, width: 200, height: 200 })

test('without climate entities the demo thermostat is listed and controlled', async (t) => {
  const page = openPage(t)
  assert.deepEqual(rows(page), ['Demo Thermostat 21°C'])
  assert.equal(activeRow(page), 'Demo Thermostat 21°C')
  assert.equal($(page, '.empty-state'), null)
  assert.equal(setTemp(page), '22°C')
  assert.equal(text($(page, '.hvac-dial-temp')), '21°C')
  assert.deepEqual(modeButtons(page), [['off', 'off', false], ['auto', 'Auto', true]])
  assert.equal($(page, '.hvac-action').getAttribute('aria-label'), 'Idle')
  assert.equal($(page, '.hvac-control').style.getPropertyValue('--temp-pct'), String((22 - 10) / 22 * 100))
})

test('demo mode buttons switch the hvac mode offline', async (t) => {
  await resetDemo(t)
  const page = openPage(t)
  click($(page, '[data-mode="off"]'))
  await settle()
  assert.deepEqual(modeButtons(page), [['off', 'off', true], ['auto', 'Auto', false]])
  assert.equal(store.getEntitiesByDomain('climate')[0].state, 'off')
  assert.equal(store.toast, null, 'the demo needs no connection')

  click($(page, '[data-mode="auto"]'))
  await settle()
  assert.deepEqual(modeButtons(page), [['off', 'off', false], ['auto', 'Auto', true]])
})

test('tapping the dial sets the target temperature from the pointer angle in steps', async (t) => {
  await resetDemo(t)
  const page = openPage(t)
  click(dialOf(page), { clientX: 100, clientY: 0 })
  assert.equal(setTemp(page), '21°C', 'the top of the dial is the middle of the range')
  await settle()
  assert.equal(store.getEntitiesByDomain('climate')[0].attributes.temperature, 21)

  click(dialOf(page), { clientX: 200, clientY: 100 })
  await settle()
  assert.equal(store.getEntitiesByDomain('climate')[0].attributes.temperature, 28.5, 'rounded to the 0.5° step')
  assert.equal(setTemp(page), '28.5°C')
})

test('dragging the dial previews the temperature and commits it once on release', async (t) => {
  await resetDemo(t)
  const page = openPage(t)
  const dial = dialOf(page)
  pointer(dial, 'pointerdown', { clientX: 100, clientY: 0 })
  pointer(document, 'pointermove', { clientX: 100, clientY: 0 })
  assert.equal(setTemp(page), '21°C')
  assert.equal(store.getEntitiesByDomain('climate')[0].attributes.temperature, 22, 'nothing is sent while dragging')

  store.selectClimate(demoId)
  await settle()
  assert.equal($(page, '.hvac-dial'), dial, 'the control is not rebuilt mid-drag')

  pointer(document, 'pointerup', { clientX: 200, clientY: 100 })
  click(dial, { clientX: 100, clientY: 0 })
  assert.equal(window._hvacDragCount, 0)
  await settle()
  assert.equal(store.getEntitiesByDomain('climate')[0].attributes.temperature, 28.5, 'the click ending the drag is ignored')
  assert.equal(setTemp(page), '28.5°C')
})

test('real thermostats are listed with their temperatures and the first is selected', async (t) => {
  await connect(t, [stue(), bad(), { entity_id: 'light.x', state: 'off', attributes: {} }])
  const page = openPage(t)
  assert.deepEqual(rows(page), ['Stue 20.5°C', 'Bad 24°C'], 'the target is shown when the current temperature is unknown')
  assert.equal(activeRow(page), 'Stue 20.5°C')
  assert.equal(setTemp(page), '21°C')
  assert.equal(text($(page, '.hvac-dial-temp')), '20.5°C')
  assert.deepEqual(modeButtons(page), [['off', 'off', false], ['heat_cool', 'Auto', true]], 'only off and auto are offered')
  const action = $(page, '.hvac-action')
  assert.equal(action.getAttribute('aria-label'), 'Heating')
  assert.ok(action.classList.contains('heating'))
})

test('choosing a thermostat in the list selects and shows it', async (t) => {
  await connect(t, [stue(), bad()])
  const page = openPage(t)
  click($(page, '[data-entity="climate.bad"]'))
  assert.equal(store.selectedClimateId, 'climate.bad')
  await settle()
  assert.equal(activeRow(page), 'Bad 24°C')
  assert.equal(text($(page, '.hvac-dial-temp')), '--')
  assert.equal(setTemp(page), '24°C')
  assert.deepEqual(modeButtons(page), [['off', 'off', true], ['heat_cool', 'Auto', false]],
    'a thermostat without listed modes still gets off and auto')
  assert.equal($(page, '.hvac-action').getAttribute('aria-label'), 'Idle')
})

test('mode buttons and the dial send set_hvac_mode and set_temperature to Home Assistant', async (t) => {
  const calls = await connect(t, [stue()])
  const page = openPage(t)
  click($(page, '[data-mode="off"]'))
  click($(page, '[data-mode="heat_cool"]'))
  click(dialOf(page), { clientX: 100, clientY: 0 })
  click(dialOf(page), { clientX: 0, clientY: 200 })
  await settle()
  assert.deepEqual(calls, [
    { domain: 'climate', service: 'set_hvac_mode', data: { hvac_mode: 'off' }, entity: 'climate.stue' },
    { domain: 'climate', service: 'set_hvac_mode', data: { hvac_mode: 'heat_cool' }, entity: 'climate.stue' },
    { domain: 'climate', service: 'set_temperature', data: { temperature: 18 }, entity: 'climate.stue' },
    { domain: 'climate', service: 'set_temperature', data: { temperature: 5 }, entity: 'climate.stue' },
  ])
})

test('the keyboard adjusts the dial one step at a time instead of guessing a position', async (t) => {
  const calls = await connect(t, [stue(), climate('climate.topp', 'heat', { friendly_name: 'Topp', temperature: 30, min_temp: 5, max_temp: 30, target_temp_step: 1, hvac_modes: ['heat'] })])
  const page = openPage(t)
  const dial = $(page, '.hvac-dial')
  assert.equal(dial.getAttribute('aria-label'), tr('hvac.set_temperature'))

  // Enter and Space on a button fire a click without a pointer position (detail 0).
  dial.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 0 }))
  const key = (name) => dial.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }))
  key('ArrowUp')
  assert.equal(setTemp(page), '22°C')
  key('ArrowRight')
  key('ArrowDown')
  key('ArrowLeft')
  key('Tab')
  await settle()
  assert.deepEqual(calls.map(({ data }) => data.temperature), [22, 23, 22, 21])

  calls.length = 0
  click($$(page, '.hvac-list .entity-row')[1])
  await settle()
  assert.equal(setTemp(page), '30°C')
  $(page, '.hvac-dial').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true }))
  await settle()
  assert.deepEqual(calls, [], 'nothing is sent above the maximum')
})

test('the dial label follows the chosen language', async (t) => {
  t.after(async () => { store.language = 'english'; await settle() })
  store.language = 'norwegian'
  const page = openPage(t)
  assert.equal($(page, '.hvac-dial').getAttribute('aria-label'), 'Still inn temperatur')
})

test('closing the page in the middle of a dial drag stops the drag', async (t) => {
  const calls = await connect(t, [stue()])
  const page = openPage(t)
  const dial = dialOf(page)
  pointer(dial, 'pointerdown', { clientX: 100, clientY: 0 })
  pointer(document, 'pointermove', { clientX: 100, clientY: 0 })
  assert.equal(window._hvacDragCount, 1)

  page._cleanup()
  assert.equal(window._hvacDragCount, 0, 'other pages are not blocked from re-rendering')
  pointer(document, 'pointermove', { clientX: 0, clientY: 200 })
  pointer(document, 'pointerup', { clientX: 0, clientY: 200 })
  await settle()
  assert.deepEqual(calls, [], 'nothing is sent after the page closed')
})

test('live updates re-render only when a thermostat or the units change', async (t) => {
  await connect(t, [stue(), { entity_id: 'light.x', state: 'off', attributes: {} }])
  const page = openPage(t)
  const control = $(page, '.hvac-control')

  store.updateEntity('light.x', { entity_id: 'light.x', state: 'on', attributes: {} })
  await settle()
  assert.equal($(page, '.hvac-control'), control, 'unrelated entities do not rebuild the control')

  store.updateEntity('climate.stue', stue({ current_temperature: 19, hvac_action: 'idle' }))
  await settle()
  assert.notEqual($(page, '.hvac-control'), control)
  assert.deepEqual(rows(page), ['Stue 19°C'])
  assert.equal($(page, '.hvac-action').getAttribute('aria-label'), 'Idle')

  store.units = 'imperial'
  t.after(() => { store.units = 'metric' })
  await settle()
  assert.deepEqual(rows(page), ['Stue 66.2°F'])
  assert.equal(setTemp(page), '69.8°F')
})

test('commands to a real thermostat without a connection show an offline toast', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  store.updateEntity('climate.stue', stue())
  t.after(() => store.updateEntity('climate.stue', null))
  const page = openPage(t)
  click($(page, '[data-mode="off"]'))
  assert.equal(store.toast, 'Home Assistant is disconnected. The command was not sent.')
  assert.equal(store.getEntity('climate.stue').state, 'heat_cool')
  t.mock.timers.tick(5000)
})

test('the blueprint view shows thermostat markers with temperatures and opens the chosen one', async (t) => {
  store.setRooms([
    { name: 'Stue', entityIds: { 'climate.stue': { x: 30, y: 40 }, 'light.x': { x: 1, y: 1 } } },
    { name: 'Bad', entityIds: { 'climate.bad': { x: 70, y: 60 } } },
  ])
  await connect(t, [stue(), bad()])
  const page = openPage(t)
  click(tab(page, 'blueprint'))
  const blueprint = $(page, '.hvac-frame .apartment-blueprint')
  assert.ok(blueprint)
  assert.ok(tab(page, 'blueprint').classList.contains('active'))
  const markers = $$(page, '.bp-overlay-marker')
  assert.deepEqual(markers.map((m) => m.dataset.entity), ['climate.stue', 'climate.bad'])
  assert.ok(markers.every((m) => m.classList.contains('hvac')))
  assert.deepEqual(markers.map((m) => text(m)), ['device_thermostat20.5°C', 'device_thermostat24°C'])

  store.updateEntity('climate.stue', stue({ current_temperature: 18.5 }))
  await settle()
  assert.equal($(page, '.apartment-blueprint'), blueprint, 'the floor plan is refreshed, not rebuilt')
  assert.equal(text($(page, '[data-entity="climate.stue"] small')), '18.5°C')

  click($(page, '.bp-overlay-marker[data-entity="climate.bad"]'))
  assert.equal(store.selectedClimateId, 'climate.bad')
  assert.ok(tab(page, 'list').classList.contains('active'), 'choosing a thermostat returns to the list')
  assert.equal(activeRow(page), 'Bad 24°C')
})

test('the demo thermostat can be placed on and opened from the floor plan offline', async (t) => {
  store.setRooms([{ name: 'Stue', entityIds: { [demoId]: { x: 50, y: 50 } } }])
  t.after(() => store.setRooms([]))
  const page = openPage(t)
  click(tab(page, 'blueprint'))
  const marker = $(page, `.bp-overlay-marker[data-entity="${demoId}"]`)
  assert.equal(marker.disabled, false)
  assert.equal(marker.getAttribute('aria-label'), 'Demo Thermostat')
  click(marker)
  assert.equal(store.selectedClimateId, demoId)
  assert.ok($(page, '.hvac-list'))
})

test('the floor plan in edit mode keeps the panel on the page', async (t) => {
  const page = openPage(t)
  assert.equal(page._canAutoReturn(), true)
  click(tab(page, 'blueprint'))
  assert.equal(page._canAutoReturn(), true)
  click($(page, '.blueprint-edit'))
  assert.equal(page._canAutoReturn(), false)
  click($(page, '.blueprint-edit'))
  assert.equal(page._canAutoReturn(), true)
})

test('the schedule view mounts the schedule editor and rebuilds it only when the thermostats change', async (t) => {
  const page = openPage(t)
  click(tab(page, 'schedule'))
  const editor = $(page, '.hvac-schedule-page .schedule-editor')
  assert.ok(editor, 'the schedule editor is shown')
  assert.equal($(page, '.hvac-tab.active').textContent, 'Schedule')
  let cleaned = 0
  const cleanup = editor.cleanup
  editor.cleanup = () => { cleaned++; cleanup() }

  editor.canAutoReturn = () => false
  assert.equal(page._canAutoReturn(), false, 'unsaved schedule changes keep the panel on the page')
  editor.canAutoReturn = () => true
  assert.equal(page._canAutoReturn(), true)

  await store.callService('climate', 'set_temperature', { temperature: 22 }, demoId)
  await settle()
  assert.equal($(page, '.schedule-editor'), editor, 'a changed temperature keeps the editor')

  store.updateEntity('climate.stue', stue())
  t.after(() => store.updateEntity('climate.stue', null))
  await settle()
  assert.equal(cleaned, 1, 'the old editor is cleaned up')
  const next = $(page, '.schedule-editor')
  assert.ok(next)
  assert.notEqual(next, editor, 'a different set of thermostats gets a new editor')

  click(tab(page, 'list'))
  assert.equal($(page, '.schedule-editor'), null)
  assert.deepEqual(rows(page), ['Stue 20.5°C'])
})

test('cleanup stops live updates', async (t) => {
  const page = mount(ThermostatsPage())
  const control = $(page, '.hvac-control')
  page._cleanup()
  store.updateEntity('climate.stue', stue())
  t.after(() => store.updateEntity('climate.stue', null))
  await settle()
  assert.equal($(page, '.hvac-control'), control)
  assert.deepEqual(rows(page), ['Demo Thermostat 21°C'])
})
