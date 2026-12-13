// Minimal browser globals for modules that touch window, localStorage or requestAnimationFrame at load time.
// Install before importing src/store.js (or anything that imports it), e.g. with a dynamic import.

export function memoryStorage(initial = {}) {
  const values = new Map(Object.entries(initial))
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key),
    clear: () => values.clear(),
    keys: () => [...values.keys()],
  }
}

export function installBrowserEnv(initialStorage = {}) {
  globalThis.window = globalThis
  globalThis.localStorage = memoryStorage(initialStorage)
  globalThis.requestAnimationFrame = (callback) => setImmediate(callback)
}

// Lets queued animation frames, microtasks and resolved fetches run.
export function flush(times = 3) {
  let chain = Promise.resolve()
  for (let i = 0; i < times; i++) chain = chain.then(() => new Promise((resolve) => setImmediate(resolve)))
  return chain
}
