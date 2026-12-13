export function isNightTime(time, start, end) {
  return start > end ? time >= start || time < end : time >= start && time < end
}

export function watchWallPanel(root, canAutoReturn, { store, onChange, document = globalThis.document }) {
  let lastActivity = Date.now()
  let lastPreferences = store.wallPanel
  let lastView = store.currentView
  // Set when someone touches a dimmed screen; dimming stays off until the panel is back on the home page.
  let dimSuspended = false
  const inputEvents = ['pointerdown', 'pointerup', 'keydown', 'wheel', 'input']

  function activity(event) {
    lastActivity = Date.now()
    if (event?.type === 'pointerdown' && root.classList.contains('night-dimmed')) {
      dimSuspended = true
      root.classList.remove('night-dimmed')
    }
  }

  function update() {
    const preferences = store.wallPanel
    if (preferences !== lastPreferences) {
      lastPreferences = preferences
      activity()
    }
    const now = new Date()
    const idle = now.getTime() - lastActivity
    if (store.connected && store.currentView !== 'home' && preferences.homeAfter > 0 &&
      idle >= preferences.homeAfter * 60000 && canAutoReturn()) {
      activity()
      store.navigate('home')
    }
    // Woken on the home page itself: dim again after the same idle time as auto-return (1 min if that is off).
    if (dimSuspended && store.currentView === 'home' && idle >= Math.max(preferences.homeAfter, 1) * 60000) {
      dimSuspended = false
    }
    const time = [now.getHours(), now.getMinutes()].map((value) => String(value).padStart(2, '0')).join(':')
    root.classList.toggle('night-dimmed', !dimSuspended &&
      preferences.nightDimming && isNightTime(time, preferences.nightStart, preferences.nightEnd))
  }

  function viewChanged() {
    if (store.currentView === lastView) return
    lastView = store.currentView
    if (lastView === 'home' && dimSuspended) {
      dimSuspended = false
      update()
    }
  }

  for (const type of inputEvents) root.addEventListener(type, activity, { capture: true, passive: true })
  document.addEventListener('visibilitychange', update)
  const timer = setInterval(update, 5000)
  const unsubscribe = onChange(() => {
    viewChanged()
    if (lastPreferences !== store.wallPanel) update()
  })
  update()
  return () => {
    clearInterval(timer)
    unsubscribe()
    document.removeEventListener('visibilitychange', update)
    for (const type of inputEvents) root.removeEventListener(type, activity, { capture: true })
  }
}
