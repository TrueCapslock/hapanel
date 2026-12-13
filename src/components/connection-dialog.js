import { store, onChange } from '../store.js'
import { t } from '../i18n.js'
import { beginBrowserLogin } from '../api/browser-session.js'

export function ConnectionDialog(config, savedUrl, initialError) {
  const container = document.createElement('div')
  container.className = 'connection-overlay'
  container.innerHTML = `
    <div class="connection-dialog">
      <h1>${t('connection.title')}</h1>
      <p>${t('connection.desc')}</p>
      <form id="conn-form">
        <div class="form-group">
          <label for="ha-url">${t('connection.url_label')}</label>
          <input type="url" id="ha-url" placeholder="${t('connection.url_placeholder')}" autocomplete="url" required />
        </div>
        <button class="btn-primary" id="ha-login" type="button">${t('connection.browser_login')}</button>
        <div class="form-group">
          <label for="ha-token">${t('connection.token_label')}</label>
          <input type="password" id="ha-token" placeholder="${t('connection.token_placeholder')}" autocomplete="off" required />
        </div>
        <p class="hint">${t('connection.hint')}</p>
        <div class="error-msg" id="conn-error"></div>
        <button class="btn-primary" id="conn-btn" type="submit">${t('connection.connect')}</button>
      </form>
    </div>
  `

  const form = container.querySelector('#conn-form')
  const urlInput = container.querySelector('#ha-url')
  const tokenInput = container.querySelector('#ha-token')
  const errorEl = container.querySelector('#conn-error')
  const manualConnect = container.querySelector('#conn-btn')
  const browserLogin = container.querySelector('#ha-login')

  urlInput.value = config.serverUrl || store.connectionUrl || savedUrl || 'http://homeassistant.local:8123'
  tokenInput.value = config.accessToken || ''

  function update() {
    const error = store.error || initialError
    errorEl.textContent = error || ''
    errorEl.style.display = error ? 'block' : 'none'
    browserLogin.disabled = store.connecting
    manualConnect.disabled = store.connecting
    manualConnect.textContent = t(store.connecting ? 'connection.connecting' : 'connection.connect')
  }
  update()
  const unsub = onChange(update)

  browserLogin.addEventListener('click', () => {
    if (!urlInput.reportValidity()) return
    try {
      beginBrowserLogin(urlInput.value)
    } catch (error) {
      errorEl.textContent = error.message
      errorEl.style.display = 'block'
    }
  })

  form.addEventListener('submit', (e) => {
    e.preventDefault()
    const url = urlInput.value.trim()
    const token = tokenInput.value.trim()
    if (!url || !token || store.connecting) return
    initialError = ''
    manualConnect.disabled = true
    manualConnect.textContent = t('connection.connecting')
    store.connect(url, token).then(() => {
      if (store.connected) tokenInput.value = ''
    })
  })

  container._cleanup = unsub
  return container
}
