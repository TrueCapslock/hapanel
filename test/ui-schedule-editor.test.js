import assert from 'node:assert/strict'
import { test } from 'node:test'
import { installDom, settle, mount, click, setValue, layout, $, $$ } from './support/dom-env.js'
import { installFakeWebSocket } from './support/fake-websocket.js'

installDom()
const { store } = await import('../src/store.js')
const { ScheduleEditor } = await import('../src/components/schedule-editor.js')
const { t: tr } = await import('../src/i18n.js')

const demoId = 'climate.dummy_thermostat'

// Mounts an editor and gives every timeline track a 1440px box, so clientX is the minute of the day.
async function editor(domain = 'climate', entities = store.getEntitiesByDomain(domain), preferred) {
  const el = mount(ScheduleEditor(domain, entities, preferred))
  for (const track of $$(el, '.schedule-time-track')) layout(track)
  await settle()
  return el
}

const markers = (el) => $$(el, '.schedule-temp-dot').map((marker) => marker.title)
const status = (el) => $(el, '[role=status]').textContent
const track = (el, day) => $(el, `.hvac-time-row[data-day=${day}] .schedule-time-track`)
const addAt = (el, day, minute) => click(track(el, day), { clientX: minute })

async function save(el) {
  $(el, 'form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
  await settle()
}

async function resetDemo() {
  const { revision } = store.getSchedule(demoId)
  store.saveSchedule(demoId, [], revision)
  await settle()
}

test('without devices the editor only shows a message', () => {
  const el = ScheduleEditor('light', [])
  assert.equal(el.textContent, tr('schedule.no_entities'))
  assert.equal($(el, 'form'), null)
})

test('an empty demo schedule loads ready for editing with the save button hidden', async (t) => {
  t.after(resetDemo)
  const el = await editor()
  assert.deepEqual(markers(el), [])
  assert.equal(status(el), '')
  assert.equal($(el, '.schedule-save').hidden, true)
  assert.equal($(el, '.schedule-save').textContent, tr('schedule.save_demo'))
  assert.equal($(el, '.schedule-value-slider').disabled, false)
  assert.equal($(el, '.schedule-value-slider').value, '22')
  assert.equal($(el, '.schedule-power').hidden, true)
  assert.equal(el.canAutoReturn(), true)
  assert.equal($($$(el, '.hvac-day-row')[0], 'span').textContent, 'Monday')
  assert.ok($(el, '.hvac-day-row [data-copy-monday]'), 'the copy button sits in the Monday row')
})

test('clicking the timeline adds a point rounded down to 15 minutes and shows the save button', async (t) => {
  t.after(resetDemo)
  const el = await editor()
  addAt(el, 'tue', 7 * 60 + 44)
  assert.deepEqual(markers(el), ['Tuesday 07:30 · 22°'])
  assert.equal($(el, '.schedule-temp-dot').style.left, `${(450 / 1440) * 100}%`)
  assert.equal($(el, '.schedule-save').hidden, false)
  assert.equal(el.canAutoReturn(), false)

  addAt(el, 'tue', 7 * 60 + 31)
  assert.equal(markers(el).length, 1, 'clicking an occupied slot selects it instead of adding a duplicate')
  addAt(el, 'sun', 23 * 60 + 59)
  assert.deepEqual(markers(el), ['Tuesday 07:30 · 22°', 'Sunday 23:45 · 22°'])
  assert.equal($(el, '.schedule-temp-dot.active').title, 'Sunday 23:45 · 22°')
})

test('a keyboard activation adds 08:00 on that day', async (t) => {
  t.after(resetDemo)
  const el = await editor()
  click(track(el, 'wed'), { detail: 0 })
  assert.deepEqual(markers(el), ['Wednesday 08:00 · 22°'])
})

test('the slider changes the selected point and the trash removes it', async (t) => {
  t.after(resetDemo)
  const el = await editor()
  addAt(el, 'mon', 6 * 60)
  addAt(el, 'mon', 18 * 60)
  setValue($(el, '.schedule-value-slider'), '19.5')
  assert.deepEqual(markers(el), ['Monday 06:00 · 22°', 'Monday 18:00 · 19.5°'])

  click($$(el, '.schedule-temp-dot')[0])
  assert.equal($(el, '.schedule-value-slider').value, '22', 'selecting a point moves the slider to its value')
  assert.equal($(el, '.schedule-trash').disabled, false)
  click($(el, '.schedule-trash'))
  assert.deepEqual(markers(el), ['Monday 18:00 · 19.5°'])
  assert.equal($(el, '.schedule-trash').disabled, true, 'nothing is selected after removing')
})

test('saving stores the schedule, rounds to the thermostat step and hides the save button', async (t) => {
  t.after(resetDemo)
  const el = await editor()
  addAt(el, 'fri', 21 * 60)
  setValue($(el, '.schedule-value-slider'), '19.3')
  addAt(el, 'mon', 6 * 60 + 30)
  setValue($(el, '.schedule-value-slider'), '40')
  await save(el)

  assert.deepEqual(store.getSchedule(demoId).points, [
    { day: 'mon', time: '06:30', value: 32 },
    { day: 'fri', time: '21:00', value: 19.5 },
  ])
  assert.equal(status(el), tr('schedule.saved_demo'))
  assert.equal($(el, '.schedule-save').hidden, true)
  assert.equal(el.canAutoReturn(), true)
  assert.equal($(el, '.schedule-temp-dot.active').title, 'Monday 06:30 · 32°', 'the selected point stays selected')

  const reopened = await editor()
  assert.deepEqual(markers(reopened), ['Monday 06:30 · 32°', 'Friday 21:00 · 19.5°'])
})

test('saved temperatures are kept within the thermostat limits even when the slider is bypassed', async (t) => {
  t.after(resetDemo)
  const el = await editor()
  addAt(el, 'tue', 8 * 60)
  const field = $(el, '.schedule-entries [name=value]')
  field.value = '40'
  field.dataset.display = ''
  await save(el)
  assert.deepEqual(store.getSchedule(demoId).points, [{ day: 'tue', time: '08:00', value: 32 }])
})

test('a schedule changed elsewhere is not overwritten', async (t) => {
  t.after(resetDemo)
  const el = await editor()
  const { revision } = store.getSchedule(demoId)
  store.saveSchedule(demoId, [{ day: 'sat', time: '10:00', value: 20 }], revision)
  addAt(el, 'mon', 600)
  await save(el)
  assert.match(status(el), /demo schedule changed/)
  assert.equal($(el, '.schedule-save').hidden, false, 'unsaved changes stay unsaved')
})

test('copying Monday adds its missing times to Tuesday–Friday', async (t) => {
  t.after(resetDemo)
  const el = await editor()
  click($(el, '[data-copy-monday]'))
  assert.equal(status(el), tr('schedule.nothing_to_copy'))
  assert.equal($(el, '.schedule-save').hidden, true)

  addAt(el, 'mon', 7 * 60)
  addAt(el, 'wed', 7 * 60)
  click($(el, '[data-copy-monday]'))
  assert.equal(status(el), tr('schedule.copied', { count: 3 }))
  assert.deepEqual(markers(el).sort(), [
    'Friday 07:00 · 22°', 'Monday 07:00 · 22°', 'Thursday 07:00 · 22°', 'Tuesday 07:00 · 22°', 'Wednesday 07:00 · 22°',
  ])
})

function pointer(type, marker, clientX, pointerId = 1) {
  marker.dispatchEvent(new PointerEvent(type, { bubbles: true, clientX, pointerId, isPrimary: true, button: 0 }))
}

// Places a marker box centred on its minute so drag offsets are zero.
function markerBox(marker, minute) {
  return layout(marker, { left: minute - 10, width: 20 })
}

test('dragging a point moves it to a new time and Escape cancels a drag', async (t) => {
  t.after(resetDemo)
  const el = await editor()
  addAt(el, 'thu', 8 * 60)
  const marker = markerBox($(el, '.schedule-temp-dot'), 480)

  pointer('pointerdown', marker, 480)
  pointer('pointermove', marker, 482)
  assert.equal(marker.classList.contains('dragging'), false, 'small movements are treated as a click')
  pointer('pointermove', marker, 600)
  assert.equal(marker.classList.contains('dragging'), true)
  assert.equal($(el, '.schedule-time-tooltip').textContent, '10:00')
  assert.equal($(el, '.schedule-time-tooltip').hidden, false)
  pointer('pointerup', marker, 615)
  assert.deepEqual(markers(el), ['Thursday 10:15 · 22°'])
  assert.equal($(el, '.schedule-time-tooltip').hidden, true)

  markerBox(marker, 615)
  pointer('pointerdown', marker, 615)
  pointer('pointermove', marker, 900)
  el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  assert.deepEqual(markers(el), ['Thursday 10:15 · 22°'], 'Escape puts the point back')
  pointer('pointerup', marker, 900)
  assert.deepEqual(markers(el), ['Thursday 10:15 · 22°'])
})

test('a point cannot be dragged onto another point at the same time', async (t) => {
  t.after(resetDemo)
  const el = await editor()
  addAt(el, 'sat', 9 * 60)
  addAt(el, 'sat', 12 * 60)
  const marker = markerBox($$(el, '.schedule-temp-dot')[1], 720)
  pointer('pointerdown', marker, 720)
  pointer('pointermove', marker, 545)
  pointer('pointerup', marker, 540)
  assert.equal(status(el), tr('schedule.time_taken'))
  assert.deepEqual(markers(el), ['Saturday 09:00 · 22°', 'Saturday 12:00 · 22°'])
})

test('the device dialog switches device and asks before discarding changes', async (t) => {
  t.after(resetDemo)
  // A thermostat the store does not know (so it needs Home Assistant) next to the offline demo thermostat.
  const stue = { entity_id: 'climate.stue', state: 'heat', attributes: { friendly_name: 'Stue', temperature: 20 } }
  const el = await editor('climate', [stue, ...store.getEntitiesByDomain('climate')], demoId)
  const dialog = $(el, '.schedule-device-dialog')
  const select = $(el, '.schedule-device')
  assert.deepEqual($$(select, 'option').map((option) => option.textContent), ['Stue', 'Demo Thermostat'])
  assert.equal(select.value, demoId, 'the preferred device is selected')

  click($(el, '.schedule-device-open'))
  assert.equal(dialog.open, true)
  assert.equal(el.canAutoReturn(), false, 'no auto-return while the dialog is open')
  click($(el, '.schedule-device-close'))
  assert.equal(dialog.open, false)
  click($(el, '.schedule-device-open'))
  click(dialog)
  assert.equal(dialog.open, false, 'clicking the backdrop closes the dialog')

  addAt(el, 'mon', 600)
  const confirms = []
  window.confirm = (message) => { confirms.push(message); return false }
  click($(el, '.schedule-device-open'))
  setValue(select, 'climate.stue', 'change')
  await settle()
  assert.equal(dialog.open, false)
  assert.deepEqual(confirms, [tr('schedule.discard')])
  assert.equal(select.value, demoId, 'cancelling keeps the current device')
  assert.deepEqual(markers(el), ['Monday 10:00 · 22°'])

  window.confirm = () => true
  setValue(select, 'climate.stue', 'change')
  await settle()
  assert.equal(status(el), 'Home Assistant is disconnected', 'the real thermostat needs a connection')
  assert.deepEqual(markers(el), [])
  assert.equal($(el, '.schedule-value-slider').disabled, true)
  assert.equal($(el, '[data-copy-monday]').disabled, true)
  assert.equal($(el, '.schedule-save').textContent, tr('schedule.save'))
})

test('cleanup closes the device dialog and ends a drag', async (t) => {
  t.after(resetDemo)
  const el = await editor()
  addAt(el, 'mon', 300)
  const marker = markerBox($(el, '.schedule-temp-dot'), 300)
  pointer('pointerdown', marker, 300)
  pointer('pointermove', marker, 400)
  click($(el, '.schedule-device-open'))
  el.cleanup()
  assert.equal($(el, '.schedule-device-dialog').open, false)
  assert.equal(marker.classList.contains('dragging'), false)
  assert.equal(markers(el)[0], 'Monday 05:00 · 22°')
})

// An in-memory automation config API for one Home Assistant server.
function automationServer(t) {
  const configs = new Map()
  const requests = []
  const original = globalThis.fetch
  t.after(() => { globalThis.fetch = original })
  globalThis.fetch = async (url, options = {}) => {
    const { pathname } = new URL(url)
    const method = options.method || 'GET'
    requests.push([method, pathname])
    if (!pathname.startsWith('/api/config/automation/config/')) return new Response('{}', { status: 404 })
    if (method === 'GET') {
      return configs.has(pathname)
        ? Response.json(configs.get(pathname))
        : Response.json({ message: 'Resource not found' }, { status: 404 })
    }
    if (method === 'POST') configs.set(pathname, JSON.parse(options.body))
    if (method === 'DELETE') configs.delete(pathname)
    return Response.json({ result: 'ok' })
  }
  return { configs, requests }
}

test('light schedules load from and save to Home Assistant automations', async (t) => {
  const ws = installFakeWebSocket({
    get_states: [
      { entity_id: 'light.stue', state: 'on', attributes: { friendly_name: 'Stue', supported_color_modes: ['brightness'] } },
      { entity_id: 'light.ute', state: 'off', attributes: { friendly_name: 'Ute', supported_color_modes: ['onoff'] } },
    ],
    get_config: {},
  })
  t.after(() => { store.disconnect(); ws.restore() })
  const server = automationServer(t)
  await store.connect('https://ha.example:8123', 'token')

  const el = await editor('light', store.getEntitiesByDomain('light'))
  assert.equal($(el, '.schedule-value-slider').hidden, false, 'a dimmable light uses the brightness slider')
  assert.equal($(el, '.schedule-value-slider').value, '50')
  addAt(el, 'mon', 7 * 60)
  setValue($(el, '.schedule-value-slider'), '0')
  addAt(el, 'mon', 18 * 60)
  setValue($(el, '.schedule-value-slider'), '100')
  addAt(el, 'tue', 18 * 60)
  setValue($(el, '.schedule-value-slider'), '35')
  assert.deepEqual(markers(el), ['Monday 07:00 · Off', 'Monday 18:00 · On', 'Tuesday 18:00 · 35%'])
  await save(el)
  assert.equal(status(el), tr('schedule.saved'))

  const config = server.configs.get('/api/config/automation/config/hapanel_weekly_light_stue')
  assert.deepEqual(config.action[0].choose.map(({ sequence: [step] }) => [step.service, step.data?.brightness_pct]), [
    ['light.turn_off', undefined], ['light.turn_on', 100], ['light.turn_on', 35],
  ])

  window.confirm = () => true
  setValue($(el, '.schedule-device'), 'light.ute', 'change')
  await settle()
  assert.equal($(el, '.schedule-value-slider').hidden, true, 'an on/off light uses an on/off picker')
  assert.equal($(el, '.schedule-power').hidden, false)
  addAt(el, 'sun', 20 * 60)
  assert.deepEqual(markers(el), ['Sunday 20:00 · On'])
  setValue($(el, '.schedule-power'), '0')
  assert.deepEqual(markers(el), ['Sunday 20:00 · Off'])

  setValue($(el, '.schedule-device'), 'light.stue', 'change')
  await settle()
  assert.deepEqual(markers(el), ['Monday 07:00 · Off', 'Monday 18:00 · On', 'Tuesday 18:00 · 35%'], 'the saved schedule is read back')

  for (const marker of $$(el, '.schedule-temp-dot')) {
    click(marker)
    click($(el, '.schedule-trash'))
  }
  await save(el)
  assert.equal(server.configs.size, 0, 'an empty schedule deletes the automation')
  assert.deepEqual(server.requests.at(-2), ['DELETE', '/api/config/automation/config/hapanel_weekly_light_stue'])
})

test('Norwegian labels are used when the language is Norwegian', async (t) => {
  globalThis.__language__ = 'norwegian'
  t.after(async () => { globalThis.__language__ = 'english'; await resetDemo() })
  const el = await editor()
  addAt(el, 'mon', 7 * 60)
  assert.deepEqual(markers(el), ['Mandag 07:00 · 22°'])
  assert.equal($(el, '[data-copy-monday]').title, 'Kopier mandag til tir–fre')
  assert.equal($(el, '.schedule-device-open').title, 'Velg enhet')
})
