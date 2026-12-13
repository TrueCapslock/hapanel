import assert from 'node:assert/strict'
import { test } from 'node:test'
import { installBrowserEnv } from './support/browser-env.js'

installBrowserEnv()
const { describeConnectionError } = await import('../src/api/connection-errors.js')
const { t } = await import('../src/i18n.js')

test('network errors from every browser and a WebSocket that never answers point at the address', () => {
  const unreachable = { field: 'url', text: t('connection.unreachable', { host: 'homeassistant.local:8123' }) }
  for (const message of [
    'Failed to fetch',
    'NetworkError when attempting to fetch resource.',
    'Load failed',
    'Network request failed',
    'Connection to Home Assistant closed',
    'Home Assistant authentication timed out',
  ]) {
    assert.deepEqual(describeConnectionError(message, ' http://homeassistant.local:8123/ '), unreachable, message)
  }
  assert.equal(unreachable.text, 'Could not find Home Assistant at homeassistant.local:8123. Check the address, or try the IP address.')
  assert.deepEqual(describeConnectionError('Failed to fetch', 'not a url'), { field: 'url', text: t('connection.unreachable', { host: 'not a url' }) })
  assert.deepEqual(describeConnectionError('Failed to fetch', ''), { field: 'url', text: t('connection.unreachable_any') })
})

test('token and address mistakes and other errors are told apart', () => {
  assert.deepEqual(describeConnectionError('Invalid Home Assistant token', 'http://ha:8123'), { field: 'token', text: t('connection.bad_token') })
  assert.deepEqual(describeConnectionError('Enter a valid Home Assistant server URL', ''), { field: 'url', text: t('connection.invalid_url') })
  assert.deepEqual(describeConnectionError('Home Assistant declined the login. Log in again.', 'http://ha:8123'),
    { field: 'general', text: 'Home Assistant declined the login. Log in again.' })
  assert.equal(describeConnectionError('', 'http://ha:8123'), null)
  assert.equal(describeConnectionError(null, 'http://ha:8123'), null)
})

test('the texts are in Norwegian when that language is chosen', (t) => {
  globalThis.__language__ = 'norwegian'
  t.after(() => { globalThis.__language__ = 'english' })
  assert.equal(describeConnectionError('Failed to fetch', 'http://192.168.1.10:8123').text,
    'Fant ikke Home Assistant på 192.168.1.10:8123. Sjekk adressen, eller prøv IP-adressen.')
})
