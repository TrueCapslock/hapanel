// A browser-like DOM (happy-dom) for component tests. Import this before src/store.js or any component,
// e.g. `const { store } = await import('../src/store.js')` after `await installDom()`.
import { after } from 'node:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'

export function installDom({ language = 'english', settings, url = 'http://localhost:5173/' } = {}) {
  if (!GlobalRegistrator.isRegistered) {
    GlobalRegistrator.register({ url, width: 1280, height: 800 })
    // Closing the window stops happy-dom's timers so the test process can exit promptly.
    after(() => GlobalRegistrator.unregister())
  }
  localStorage.clear()
  if (settings || language) {
    localStorage.setItem('hapanel_settings', JSON.stringify({ language, ...settings }))
  }
  // Components fetch weather on start-up; answer with an empty forecast unless a test replaces fetch.
  globalThis.fetch = async () => new Response(JSON.stringify({ properties: { timeseries: [] } }))
}

// Runs queued animation frames, microtasks and timers that are due now.
export async function settle(times = 4) {
  for (let i = 0; i < times; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0))
    await new Promise((resolve) => requestAnimationFrame(resolve))
  }
}

export function mount(element) {
  document.body.replaceChildren(element)
  return element
}

export function click(element, init = {}) {
  element.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1, ...init }))
}

export function setValue(element, value, type = 'input') {
  element.value = value
  element.dispatchEvent(new Event(type, { bubbles: true }))
}

export const $ = (root, selector) => root.querySelector(selector)
export const $$ = (root, selector) => [...root.querySelectorAll(selector)]

// happy-dom has no layout engine: give an element a fixed box so pointer positions map to times.
export function layout(element, { left = 0, top = 0, width = 1440, height = 40 } = {}) {
  element.getBoundingClientRect = () => ({ x: left, y: top, left, top, width, height, right: left + width, bottom: top + height })
  return element
}
