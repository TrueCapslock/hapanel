import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

const prefix = '/__hapanel_automation/'
const defaultServer = 'http://homeassistant.local:8123'
const loopbackPeers = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1'])

export function automationProxy() {
  return {
    name: 'hapanel-automation-proxy',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(async (request, response, next) => {
        if (!request.url?.startsWith(prefix)) return next()
        const key = request.url.slice(prefix.length)
        const localHost = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(request.headers.host || '')
        const localOrigin = !request.headers.origin || request.headers.origin === 'http://' + request.headers.host
          || request.headers.origin === 'https://' + request.headers.host
        if (!loopbackPeers.has(request.socket.remoteAddress) || !localHost || !localOrigin ||
          !['GET', 'POST', 'DELETE'].includes(request.method) ||
          !/^hapanel_weekly_(?:light|climate)_[a-z0-9_]+$/.test(key)) {
          response.writeHead(403).end()
          return
        }
        if (!request.headers.authorization) {
          response.writeHead(401).end()
          return
        }

        try {
          const config = await readFile(join(server.config.root, 'hapanel.config.json'), 'utf8')
            .then((value) => JSON.parse(value.replace(/^\uFEFF/, '')))
            .catch((error) => {
              if (error.code === 'ENOENT') return {}
              throw error
            })
          const target = new URL(config.serverUrl?.trim() || defaultServer)
          const baseUrl = target.href.replace(/\/+$/, '')
          if (!['http:', 'https:'].includes(target.protocol) || target.username || target.password ||
            target.search || target.hash || request.headers['x-hapanel-server'] !== baseUrl) {
            response.writeHead(421).end()
            return
          }

          const upstream = await fetch(baseUrl + '/api/config/automation/config/' + key, {
            method: request.method,
            headers: {
              Authorization: request.headers.authorization,
              Accept: 'application/json',
              ...(request.method === 'POST' ? { 'Content-Type': 'application/json' } : {}),
            },
            body: request.method === 'POST' ? request : undefined,
            duplex: 'half',
            redirect: 'error',
            signal: AbortSignal.timeout(10000),
          })
          const body = Buffer.from(await upstream.arrayBuffer())
          response.writeHead(upstream.status, {
            'Content-Type': upstream.headers.get('content-type') || 'text/plain',
            'Cache-Control': 'no-store',
          }).end(body)
        } catch (error) {
          const message = error.name === 'TimeoutError'
            ? 'The local proxy timed out waiting for Home Assistant.'
            : 'The local proxy could not connect to Home Assistant. Check serverUrl in hapanel.config.json.'
          response.writeHead(502, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
            .end(JSON.stringify({ message }))
        }
      })
    },
  }
}
