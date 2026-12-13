import { store, onChange } from '../store.js'
import { t } from '../i18n.js'
import { beginBrowserLogin } from '../api/browser-session.js'
import { describeConnectionError } from '../api/connection-errors.js'

export function ConnectionDialog(config, savedUrl, initialError) {
  const container = document.createElement('div')
  container.className = 'connection-overlay'
  container.innerHTML = `
    <div class="connection-dialog">
      <h1>${t('connection.title')}</h1>
      <p>${t('connection.desc')}</p>
      <form id="conn-form" novalidate>
        <div class="form-group">
          <label for="ha-url">${t('connection.url_label')}</label>
          <input type="url" id="ha-url" placeholder="${t('connection.url_placeholder')}" autocomplete="url" required aria-describedby="url-error url-hint" />
          <p class="field-error" id="url-error" role="alert" hidden></p>
          <p class="hint field-hint" id="url-hint" hidden>${t('connection.url_hint')}</p>
        </div>
        <button class="btn-primary" id="ha-login" type="button">${t('connection.browser_login')}</button>
        <div class="form-group">
          <label for="ha-token">${t('connection.token_label')}</label>
          <input type="password" id="ha-token" placeholder="${t('connection.token_placeholder')}" autocomplete="off" required aria-describedby="token-error token-hint" />
          <p class="field-error" id="token-error" role="alert" hidden></p>
          <p class="hint field-hint" id="token-hint">${t('connection.token_hint')}</p>
        </div>
        <div class="error-msg" id="conn-error" role="alert"></div>
        <button class="btn-primary" id="conn-btn" type="submit">${t('connection.connect')}</button>
      </form>
    </div>
  `

  const form = container.querySelector('#conn-form')
  const urlInput = container.querySelector('#ha-url')
  const tokenInput = container.querySelector('#ha-token')
  const urlError = container.querySelector('#url-error')
  const urlHint = container.querySelector('#url-hint')
  const tokenError = container.querySelector('#token-error')
  const errorEl = container.querySelector('#conn-error')
  const manualConnect = container.querySelector('#conn-btn')
  const browserLogin = container.querySelector('#ha-login')
  let localError = '' // from the browser login button, which does not go through the store
  let dismissed = '' // an error the user has started to fix by editing its field

  urlInput.value = config.serverUrl || store.connectionUrl || savedUrl || 'http://homeassistant.local:8123'
  tokenInput.value = config.accessToken || ''

  function currentError() {
    return localError || store.error || initialError || ''
  }

  function update() {
    const raw = currentError()
    const error = raw && raw !== dismissed ? describeConnectionError(raw, urlInput.value) : null
    const on = (field) => error?.field === field
    urlError.textContent = on('url') ? error.text : ''
    urlError.hidden = !on('url')
    urlHint.hidden = !on('url')
    urlInput.setAttribute('aria-invalid', String(on('url')))
    tokenError.textContent = on('token') ? error.text : ''
    tokenError.hidden = !on('token')
    tokenInput.setAttribute('aria-invalid', String(on('token')))
    errorEl.textContent = on('general') ? error.text : ''
    errorEl.style.display = on('general') ? 'block' : 'none'
    browserLogin.disabled = store.connecting
    manualConnect.disabled = store.connecting
    manualConnect.textContent = t(store.connecting ? 'connection.connecting' : 'connection.connect')
  }
  update()
  const unsub = onChange(update)

  // Editing the field an error is about hides that error until the next attempt.
  for (const [input, field] of [[urlInput, 'url'], [tokenInput, 'token']]) {
    input.addEventListener('input', () => {
      const raw = currentError()
      if (raw && describeConnectionError(raw, urlInput.value)?.field === field) {
        dismissed = raw
        update()
      }
    })
  }

  function validUrl() {
    if (urlInput.checkValidity()) return true
    localError = 'Enter a valid Home Assistant server URL'
    dismissed = ''
    update()
    urlInput.focus()
    return false
  }

  browserLogin.addEventListener('click', () => {
    if (!validUrl()) return
    try {
      beginBrowserLogin(urlInput.value)
    } catch (error) {
      localError = error.message
      dismissed = ''
      update()
    }
  })

  form.addEventListener('submit', (e) => {
    e.preventDefault()
    if (!validUrl()) return
    const url = urlInput.value.trim()
    const token = tokenInput.value.trim()
    if (!token) {
      tokenInput.reportValidity()
      return
    }
    if (store.connecting) return
    initialError = ''
    localError = ''
    dismissed = ''
    manualConnect.disabled = true
    manualConnect.textContent = t('connection.connecting')
    store.connect(url, token).then(() => {
      if (store.connected) tokenInput.value = ''
    })
  })

  container._cleanup = unsub
  return container
}
