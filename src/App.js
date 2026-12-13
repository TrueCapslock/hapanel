import { describeConnectionError } from './api/connection-errors.js'
import { store, onChange } from './store.js'
import { t, locale } from './i18n.js'
import { getSavedUrl } from './api/auth.js'
import { loadConnectionConfig } from './api/connection-config.js'
import { loadBrowserSession } from './api/browser-session.js'
import { HomePage } from './components/home-page.js'
import { Overview } from './components/overview.js'
import { LightsPage } from './components/lights-page.js'
import { ThermostatsPage } from './components/thermostats-page.js'
import { SettingsPage } from './components/settings-page.js'
import { ConnectionDialog } from './components/connection-dialog.js'
import { watchWallPanel } from './wall-panel.js'

const pages = {
  home: HomePage,
  overview: Overview,
  lights: LightsPage,
  thermostats: ThermostatsPage,
  settings: SettingsPage,
}

function getTabs() {
  return [
    { id: 'overview', label: t('app.weather') },
    { id: 'lights', label: t('app.lighting') },
    { id: 'thermostats', label: t('app.hvac') },
  ]
}

function formatTime(d) {
  return d.toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit', hourCycle: store.language === 'norwegian' ? 'h23' : undefined })
}

function formatDate(d) {
  return d.toLocaleDateString(locale(), { weekday: 'long', month: 'long', day: 'numeric' })
}

export function App() {
  const el = document.createElement('div')
  el.id = 'app-root'
  let lastConnected = null
  let lastView = null
  let lastLanguage = null
  let loadingConfig = true
  let configError = ''
  let loginError = ''
  let config = {}
  let session = null
  let activePage
  const savedUrl = getSavedUrl()

  function disconnect() {
    session?.logout().catch(() => {})
    session = null
    store.disconnect()
  }

  async function connectFromConfig() {
    loadingConfig = true
    configError = ''
    loginError = ''
    render()
    try {
      config = await loadConnectionConfig()
    } catch (error) {
      configError = error.message
    }
    if (!configError) {
      try {
        session = await loadBrowserSession(config.serverUrl)
      } catch (error) {
        session = null
        loginError = error.message
      }
    }
    loadingConfig = false
    const url = session?.url || config.serverUrl
    const token = session?.getToken || config.accessToken
    if (!configError && !loginError && url && token) {
      const connecting = store.connect(url, token)
      render()
      await connecting
    }
    render()
  }

  function renderConnectionStatus() {
    const overlay = document.createElement('div')
    overlay.className = 'connection-overlay'
    const panel = document.createElement('section')
    panel.className = 'connection-dialog'
    const heading = document.createElement('h1')
    heading.textContent = t('connection.title')
    const message = document.createElement('p')
    message.setAttribute('role', 'status')
    const error = configError || store.error
    const described = configError ? null : describeConnectionError(store.error, store.connectionUrl || config.serverUrl)
    if (loadingConfig || store.connecting) {
      message.textContent = t(loadingConfig ? 'connection.loading_config' : 'connection.connecting')
    } else {
      message.textContent = described?.text || error || t('connection.disconnected')
    }
    panel.append(heading, message)
    if (!loadingConfig && !store.connecting && described?.field === 'url') {
      const hint = document.createElement('p')
      hint.className = 'hint'
      hint.textContent = t('connection.url_hint')
      panel.append(hint)
    }
    if (!loadingConfig && !store.connecting) {
      const retry = document.createElement('button')
      retry.type = 'button'
      retry.className = 'btn-primary'
      retry.textContent = t(error ? 'connection.retry' : 'connection.connect')
      retry.addEventListener('click', connectFromConfig)
      panel.append(retry)
    }
    overlay.append(panel)
    return overlay
  }

  function render() {
    lastConnected = store.connected
    lastView = store.currentView
    lastLanguage = store.language
    activePage = null

    while (el.firstChild) {
      const child = el.firstChild
      if (child._cleanup) child._cleanup()
      el.removeChild(child)
    }

    if (!store.connected) {
      const hasConfig = config.serverUrl && config.accessToken
      if (loadingConfig || configError || session || (hasConfig && !loginError)) {
        el.appendChild(renderConnectionStatus())
      } else {
        el.appendChild(ConnectionDialog(config, savedUrl, loginError))
      }
      return
    }

    const main = document.createElement('main')
    main.className = `main view-${store.currentView}`

    const header = document.createElement('header')
    header.className = 'app-header'
    header.innerHTML = `
      <div class="header-left">
        ${store.currentView === 'home' ? '' : `<button class="header-back" type="button" aria-label="${t('app.back_home')}"><span class="material-symbols-rounded" aria-hidden="true">arrow_back</span></button>`}
        <div class="header-title"></div>
      </div>
      <div class="header-time"></div>
      <div class="header-right"><div class="header-date"></div></div>
    `
    // The home page has no back arrow; disconnecting is done under Settings › Connection.
    header.querySelector('.header-back')?.addEventListener('click', () => store.navigate('home'))
    const tabs = getTabs()
    const updateHeader = () => {
      const now = new Date()
      header.querySelector('.header-title').textContent = store.currentView === 'home'
        ? t('app.home')
        : store.currentView === 'settings'
        ? t('app.settings')
        : tabs.find((t) => t.id === store.currentView)?.label || t('app.hapanel')
      header.querySelector('.header-time').textContent = formatTime(now)
      header.querySelector('.header-date').textContent = formatDate(now)
    }
    updateHeader()
    const headerTimer = setInterval(updateHeader, 60000)
    main.appendChild(header)

    const connectionStatus = document.createElement('div')
    connectionStatus.className = 'connection-status'
    connectionStatus.innerHTML = '<button class="connection-dot" type="button" aria-expanded="false"><span class="connection-label"></span></button><div class="connection-tooltip" role="status" hidden></div>'
    const dot = connectionStatus.querySelector('.connection-dot')
    const label = connectionStatus.querySelector('.connection-label')
    const tooltip = connectionStatus.querySelector('.connection-tooltip')
    header.querySelector('.header-right').appendChild(connectionStatus)
    let tooltipTimer
    const hideTooltip = () => {
      clearTimeout(tooltipTimer)
      tooltip.hidden = true
      dot.setAttribute('aria-expanded', 'false')
    }
    dot.addEventListener('click', () => {
      if (!tooltip.hidden) return hideTooltip()
      tooltip.hidden = false
      dot.setAttribute('aria-expanded', 'true')
      clearTimeout(tooltipTimer)
      tooltipTimer = setTimeout(hideTooltip, 5000)
    })
    const outsideClick = (event) => {
      if (!connectionStatus.contains(event.target)) hideTooltip()
    }
    document.addEventListener('pointerdown', outsideClick)
    updateConnectionStatus()
    const unsubStatus = onChange(updateConnectionStatus)

    function updateConnectionStatus() {
      connectionStatus.classList.toggle('offline', !store.online)
      const state = t(store.online ? 'app.online' : 'app.reconnecting')
      const update = store.lastDeviceUpdate
      const last = update == null ? '' : t('app.last_update', {
        time: new Date(update).toLocaleString(locale(), { dateStyle: 'short', timeStyle: 'short' }),
      })
      if (dot.getAttribute('aria-label') !== state) dot.setAttribute('aria-label', state)
      const short = t(store.online ? 'app.status_online' : 'app.status_offline')
      if (label.textContent !== short) label.textContent = short
      const message = [state, last].filter(Boolean).join('\n')
      if (tooltip.textContent !== message) tooltip.textContent = message
    }

    const tabbar = document.createElement('div')
    tabbar.className = 'tabbar'
    tabbar.innerHTML = `
      <div class="segmented">
        ${tabs.map((tab) => `
          <button class="seg-btn${store.currentView === tab.id ? ' active' : ''}" type="button" data-view="${tab.id}">${tab.label}</button>
        `).join('')}
      </div>
    `
    tabbar.querySelectorAll('[data-view]').forEach((btn) => {
      btn.addEventListener('click', () => store.navigate(btn.dataset.view))
    })
    main.appendChild(tabbar)

    const Page = pages[store.currentView] || HomePage
    const pageEl = Page()
    activePage = pageEl
    main.appendChild(pageEl)

    main._cleanup = () => {
      clearInterval(headerTimer)
      clearTimeout(tooltipTimer)
      document.removeEventListener('pointerdown', outsideClick)
      unsubStatus()
      if (pageEl._cleanup) pageEl._cleanup()
    }

    el.appendChild(main)
  }

  const unsub = onChange(() => {
    if (store.connected !== lastConnected || store.currentView !== lastView ||
      store.language !== lastLanguage) {
      render()
    }
  })
  connectFromConfig()

  const toastEl = document.createElement('div')
  toastEl.className = 'toast'
  toastEl.setAttribute('role', 'status')
  document.body.appendChild(toastEl)
  let shownToast = null
  let shownAction = null
  const unsubToast = onChange(() => {
    if (store.toast) {
      // Only rebuild when the toast changes, so a press on its button is not lost to a re-render.
      if (store.toast !== shownToast || store.toastAction !== shownAction) {
        shownToast = store.toast
        shownAction = store.toastAction
        toastEl.textContent = shownToast
        toastEl.classList.toggle('has-action', !!shownAction)
        if (shownAction) {
          const action = shownAction
          const button = document.createElement('button')
          button.type = 'button'
          button.className = 'toast-action'
          button.textContent = action.label
          button.addEventListener('click', () => {
            store.dismissToast()
            action.run()
          })
          toastEl.appendChild(button)
        }
      }
      toastEl.classList.add('visible')
    } else {
      shownToast = null
      shownAction = null
      toastEl.classList.remove('visible', 'has-action')
    }
  })
  // Pages ask for a disconnect with this event, for example the Connection settings.
  el.addEventListener('hapanel:disconnect', disconnect)
  const stopWallPanel = watchWallPanel(el, () =>
    !el.querySelector('.location-picker') && (activePage?._canAutoReturn?.() ?? true), { store, onChange })

  el._cleanup = () => {
    stopWallPanel()
    unsub()
    unsubToast()
    el.removeEventListener('hapanel:disconnect', disconnect)
    toastEl.remove()
  }
  return el
}
