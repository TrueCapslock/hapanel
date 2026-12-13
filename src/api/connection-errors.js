import { t } from '../i18n.js'

// Errors that mean the server did not answer at that address: the browser's own fetch errors
// ("Failed to fetch" in Chrome, "NetworkError…" in Firefox, "Load failed" in Safari) and a WebSocket
// that closed or never answered before login.
const UNREACHABLE = /failed to fetch|networkerror|load failed|network request failed|connection to home assistant closed|authentication timed out/i
const BAD_TOKEN = /invalid home assistant token/i
const BAD_URL = /valid home assistant server url/i

function hostOf(url) {
  try {
    return new URL(url).host || url
  } catch {
    return url
  }
}

// Turns a raw connection error into a readable text and the form field it is about:
// 'url' (the address), 'token' or 'general'.
export function describeConnectionError(message, url) {
  if (!message) return null
  if (UNREACHABLE.test(message)) {
    const host = url ? hostOf(url.trim()) : ''
    return { field: 'url', text: host ? t('connection.unreachable', { host }) : t('connection.unreachable_any') }
  }
  if (BAD_TOKEN.test(message)) return { field: 'token', text: t('connection.bad_token') }
  if (BAD_URL.test(message)) return { field: 'url', text: t('connection.invalid_url') }
  return { field: 'general', text: message }
}
