import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isNightTime, watchWallPanel } from '../src/wall-panel.js'

const minute = 60000

class FakeRoot extends EventTarget {
  constructor() {
    super()
    const classes = new Set()
    this.classList = {
      contains: (name) => classes.has(name),
      remove: (name) => classes.delete(name),
      toggle: (name, force) => {
        const on = force ?? !classes.has(name)
        if (on) classes.add(name)
        else classes.delete(name)
        return on
      },
    }
  }

  get dimmed() {
    return this.classList.contains('night-dimmed')
  }

  touch() {
    this.dispatchEvent(new Event('pointerdown'))
    this.dispatchEvent(new Event('pointerup'))
  }
}

function fakeStore({ view = 'lights', ...wallPanel } = {}) {
  const listeners = new Set()
  const store = {
    connected: true,
    currentView: view,
    wallPanel: { nightDimming: true, nightStart: '22:00', nightEnd: '07:00', homeAfter: 2, ...wallPanel },
    navigations: [],
    navigate(next) {
      store.navigations.push(next)
      store.currentView = next
      store.notify()
    },
    setWallPanel(changes) {
      store.wallPanel = { ...store.wallPanel, ...changes }
      store.notify()
    },
    notify() {
      for (const listener of [...listeners]) listener()
    },
  }
  const onChange = (listener) => {
    listeners.add(listener)
    return () => listeners.delete(listener)
  }
  return { store, onChange, listeners }
}

// Starts the watcher at a local wall-clock time, with mocked Date and setInterval.
function setup(t, { hour = 23, minutes = 0, canAutoReturn = () => true, ...options } = {}) {
  t.mock.timers.enable({ apis: ['setInterval', 'Date'], now: new Date(2026, 11, 13, hour, minutes).getTime() })
  const root = new FakeRoot()
  const document = new EventTarget()
  const { store, onChange, listeners } = fakeStore(options)
  const stop = watchWallPanel(root, canAutoReturn, { store, onChange, document })
  t.after(stop)
  return { root, store, listeners, document, stop, tick: (ms) => t.mock.timers.tick(ms) }
}

test('night time covers ranges that pass midnight and excludes the end time', () => {
  assert.equal(isNightTime('23:30', '22:00', '07:00'), true)
  assert.equal(isNightTime('03:00', '22:00', '07:00'), true)
  assert.equal(isNightTime('22:00', '22:00', '07:00'), true)
  assert.equal(isNightTime('07:00', '22:00', '07:00'), false)
  assert.equal(isNightTime('12:00', '22:00', '07:00'), false)
  assert.equal(isNightTime('13:00', '12:00', '14:00'), true)
  assert.equal(isNightTime('14:00', '12:00', '14:00'), false)
  assert.equal(isNightTime('11:59', '12:00', '14:00'), false)
})

test('wall panel dims only inside the night window while dimming is enabled', (t) => {
  const { root, store, tick } = setup(t, { hour: 21, minutes: 59 })
  assert.equal(root.dimmed, false)
  tick(minute)
  assert.equal(root.dimmed, true)

  store.setWallPanel({ nightDimming: false })
  assert.equal(root.dimmed, false)
  store.setWallPanel({ nightDimming: true })
  assert.equal(root.dimmed, true)

  tick(9 * 60 * minute)
  assert.equal(root.dimmed, false)
})

test('a touch on a dimmed screen keeps it undimmed until the panel is back on the home page', (t) => {
  const { root, store, tick } = setup(t, { view: 'lights', homeAfter: 0 })
  assert.equal(root.dimmed, true)

  root.touch()
  assert.equal(root.dimmed, false)
  tick(10 * minute)
  assert.equal(root.dimmed, false, 'stays undimmed while idle away from home')

  store.navigate('thermostats')
  tick(5000)
  assert.equal(root.dimmed, false, 'stays undimmed when switching pages')

  store.navigate('home')
  assert.equal(root.dimmed, true, 'dims again on returning home')
})

test('only a touch on a dimmed screen suspends dimming', (t) => {
  const { root, store, tick } = setup(t, { hour: 21, minutes: 0, view: 'lights', homeAfter: 0 })
  root.touch()
  tick(60 * minute)
  assert.equal(root.dimmed, true, 'activity before the night window does not suspend dimming')
  root.dispatchEvent(new Event('keydown'))
  tick(5000)
  assert.equal(root.dimmed, true, 'non-touch input does not undim')
  assert.equal(store.navigations.length, 0)
})

test('auto-return to home ends the suspension and dims the screen again', (t) => {
  const { root, store, tick } = setup(t, { view: 'lights', homeAfter: 2 })
  root.touch()
  assert.equal(root.dimmed, false)

  tick(2 * minute - 5000)
  assert.deepEqual(store.navigations, [])
  assert.equal(root.dimmed, false)

  tick(5000)
  assert.deepEqual(store.navigations, ['home'])
  assert.equal(root.dimmed, true)
})

test('auto-return waits while the page refuses it or Home Assistant is disconnected', (t) => {
  let allowed = false
  const { root, store, tick } = setup(t, { view: 'lights', homeAfter: 1, canAutoReturn: () => allowed })
  root.touch()
  tick(5 * minute)
  assert.deepEqual(store.navigations, [])
  assert.equal(root.dimmed, false)

  allowed = true
  store.connected = false
  tick(5000)
  assert.deepEqual(store.navigations, [])

  store.connected = true
  tick(5000)
  assert.deepEqual(store.navigations, ['home'])
  assert.equal(root.dimmed, true)
})

test('a touch on the home page re-dims after the auto-return idle time', (t) => {
  const { root, tick } = setup(t, { view: 'home', homeAfter: 3 })
  root.touch()
  assert.equal(root.dimmed, false)
  tick(3 * minute - 5000)
  assert.equal(root.dimmed, false)
  tick(5000)
  assert.equal(root.dimmed, true)

  root.touch()
  tick(minute)
  root.touch()
  tick(3 * minute - 5000)
  assert.equal(root.dimmed, false, 'new activity restarts the idle time')
  tick(5000)
  assert.equal(root.dimmed, true)
})

test('a touch on the home page re-dims after one minute when auto-return is off', (t) => {
  const { root, store, tick } = setup(t, { view: 'home', homeAfter: 0 })
  root.touch()
  tick(minute - 5000)
  assert.equal(root.dimmed, false)
  tick(5000)
  assert.equal(root.dimmed, true)
  assert.deepEqual(store.navigations, [])
})

test('stopping the watcher removes its timer and listeners', (t) => {
  const { root, listeners, stop, tick, store } = setup(t, { view: 'lights', homeAfter: 1 })
  assert.equal(listeners.size, 1)
  stop()
  assert.equal(listeners.size, 0)

  root.touch()
  assert.equal(root.dimmed, true, 'touch no longer undims')
  root.classList.remove('night-dimmed')
  tick(10 * minute)
  assert.equal(root.dimmed, false, 'timer no longer re-dims')
  assert.deepEqual(store.navigations, [])
})
