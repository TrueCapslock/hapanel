const URL_KEY = 'hapanel:connectionUrl'
const LEGACY_KEYS = ['hapanel:connection', 'hapanel_connection', 'connectionUrl', 'ha_url', 'serverUrl', 'hapanel:connectionToken', 'connectionToken', 'ha_token', 'token']

export function normalizeServerUrl(value) {
  const url = new URL(value.trim())
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw new Error('Enter a valid Home Assistant server URL')
  }
  return url.href.replace(/\/+$/, '')
}

export function getSavedUrl() {
  try {
    let url = localStorage.getItem(URL_KEY)
    for (const key of LEGACY_KEYS.slice(0, 2)) {
      try {
        const value = JSON.parse(localStorage.getItem(key))
        url ||= value?.url || value?.serverUrl || value?.connectionUrl
      } catch {
        // Continue migrating the remaining keys.
      }
    }
    url ||= localStorage.getItem('connectionUrl') || localStorage.getItem('ha_url') || localStorage.getItem('serverUrl')
    for (const key of LEGACY_KEYS) localStorage.removeItem(key)
    if (typeof url === 'string' && url) {
      saveUrl(url)
      return localStorage.getItem(URL_KEY) || ''
    }
  } catch {
    // Storage may be unavailable.
  }
  return ''
}

export function saveUrl(url) {
  try {
    const parsed = new URL(url)
    if (['http:', 'https:'].includes(parsed.protocol) && !parsed.username && !parsed.password) {
      localStorage.setItem(URL_KEY, parsed.origin + parsed.pathname)
    }
  } catch {
    // Connecting does not depend on browser storage.
  }
}
