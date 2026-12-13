import { sha256 } from '@noble/hashes/sha2.js'
import { normalizeServerUrl } from './auth.js'

const SESSION_KEY = 'hapanel:browserSession'
const PENDING_KEY = 'hapanel:pendingLogin'
const CALLBACK = 'hapanel_login'

function read(storage, key) {
  try {
    return JSON.parse(storage.getItem(key))
  } catch {
    return null
  }
}

function base64url(bytes) {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function beginBrowserLogin(serverUrl) {
  const url = normalizeServerUrl(serverUrl)
  const callback = new URL(location.href)
  callback.search = ''
  callback.hash = ''
  callback.searchParams.set(CALLBACK, '1')
  const clientId = callback.origin + '/'
  const state = base64url(crypto.getRandomValues(new Uint8Array(32)))
  const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)))
  const challenge = base64url(sha256(new TextEncoder().encode(verifier)))
  sessionStorage.setItem(PENDING_KEY, JSON.stringify({ url, clientId, state, verifier, started: Date.now() }))
  const authUrl = new URL(url + '/auth/authorize')
  authUrl.search = new URLSearchParams({
    client_id: clientId, redirect_uri: callback.href, response_type: 'code',
    state, code_challenge: challenge, code_challenge_method: 'S256',
  }).toString()
  location.assign(authUrl.href)
}

async function oauthRequest(url, endpoint, fields) {
  return fetch(url + '/auth/' + endpoint, {
    method: 'POST',
    body: new URLSearchParams(fields),
    cache: 'no-store',
    redirect: 'error',
    credentials: 'omit',
    signal: AbortSignal.timeout(10000),
  })
}

function readSaved() {
  return read(localStorage, SESSION_KEY)
}

function clearSaved(refreshToken) {
  if (readSaved()?.refreshToken === refreshToken) localStorage.removeItem(SESSION_KEY)
}

function createSession(saved, initial) {
  const { url, clientId, refreshToken } = saved
  let current = initial && { token: initial.access_token, expires: Date.now() + initial.expires_in * 1000 }
  let refreshing
  let loggedOut = false

  async function refresh() {
    const response = await oauthRequest(url, 'token', {
      grant_type: 'refresh_token', refresh_token: refreshToken, client_id: clientId,
    })
    if (loggedOut) throw new Error('Home Assistant session was closed.')
    if ([400, 401, 403].includes(response.status)) {
      clearSaved(refreshToken)
      throw new Error('Home Assistant login expired. Log in again.')
    }
    if (!response.ok) throw new Error('Could not renew the Home Assistant login.')
    const token = await response.json()
    if (typeof token.access_token !== 'string' || !Number.isFinite(token.expires_in)) {
      throw new Error('Home Assistant returned an invalid login response.')
    }
    current = { token: token.access_token, expires: Date.now() + token.expires_in * 1000 }
    return current.token
  }

  return {
    url,
    async getToken() {
      if (loggedOut) throw new Error('Home Assistant session was closed.')
      if (current && current.expires - Date.now() > 60000) return current.token
      refreshing ??= refresh().finally(() => { refreshing = null })
      return refreshing
    },
    logout() {
      loggedOut = true
      current = null
      clearSaved(refreshToken)
      return oauthRequest(url, 'revoke', { token: refreshToken })
    },
  }
}

export async function loadBrowserSession(configuredUrl) {
  const callback = new URL(location.href)
  if (callback.searchParams.get(CALLBACK) === '1') {
    const pending = read(sessionStorage, PENDING_KEY)
    sessionStorage.removeItem(PENDING_KEY)
    const state = callback.searchParams.get('state')
    const code = callback.searchParams.get('code')
    for (const key of [CALLBACK, 'state', 'code', 'error', 'error_description']) callback.searchParams.delete(key)
    history.replaceState(history.state, '', callback)
    if (!pending || state !== pending.state || !code || Date.now() - pending.started > 600000) {
      throw new Error('Home Assistant login could not be completed. Log in again.')
    }
    if (configuredUrl && pending.url !== normalizeServerUrl(configuredUrl)) {
      throw new Error('Home Assistant server changed. Log in again.')
    }
    const response = await oauthRequest(pending.url, 'token', {
      grant_type: 'authorization_code', code, client_id: pending.clientId, code_verifier: pending.verifier,
    })
    if (!response.ok) throw new Error('Home Assistant declined the login. Log in again.')
    const token = await response.json()
    if (typeof token.refresh_token !== 'string' || typeof token.access_token !== 'string' ||
      !Number.isFinite(token.expires_in)) {
      throw new Error('Home Assistant returned an invalid login response.')
    }
    const saved = { url: pending.url, clientId: pending.clientId, refreshToken: token.refresh_token }
    localStorage.setItem(SESSION_KEY, JSON.stringify(saved))
    return createSession(saved, token)
  }

  const saved = readSaved()
  if (!saved?.refreshToken || saved.clientId !== location.origin + '/') return null
  if (configuredUrl && saved.url !== normalizeServerUrl(configuredUrl)) return null
  const url = normalizeServerUrl(saved.url)
  return createSession({ ...saved, url })
}
