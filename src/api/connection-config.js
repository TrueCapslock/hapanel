export async function loadConnectionConfig() {
  const response = await fetch('./hapanel.config.json', {
    headers: { Accept: 'application/json' },
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(5000),
  })
  if (response.status === 404) return {}
  if (!response.ok) throw new Error('Could not load hapanel.config.json (HTTP ' + response.status + ')')

  let config
  try {
    config = await response.json()
  } catch {
    throw new Error('hapanel.config.json must contain valid JSON')
  }
  if (!config || typeof config !== 'object' || Array.isArray(config) ||
    (config.serverUrl != null && typeof config.serverUrl !== 'string') ||
    (config.accessToken != null && typeof config.accessToken !== 'string')) {
    throw new Error('hapanel.config.json must use text values for serverUrl and accessToken')
  }
  return {
    serverUrl: config.serverUrl?.trim(),
    accessToken: config.accessToken?.trim(),
  }
}
