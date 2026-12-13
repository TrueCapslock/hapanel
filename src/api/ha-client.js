import { getSchedule, saveSchedule } from './schedules.js'
import { normalizeServerUrl } from './auth.js'

export class HAClient {
  constructor(baseUrl, token, { onStates, onStateChange, onStatus } = {}) {
    this.baseUrl = normalizeServerUrl(baseUrl)
    this.token = token
    this.onStates = onStates
    this.onStateChange = onStateChange
    this.onStatus = onStatus
    this.ws = null
    this.msgId = 1
    this.pending = new Map()
    this.connected = false
    this.stopped = false
    this.reconnectTimer = null
    this.heartbeat = null
  }

  async connect() {
    const accessToken = typeof this.token === 'function' ? await this.token() : this.token
    if (this.stopped) throw new Error('Disconnected from Home Assistant')
    const ws = new WebSocket(this.baseUrl.replace(/^http/, 'ws') + '/api/websocket')
    this.ws = ws
    let bufferedChanges = []

    try {
      await new Promise((resolve, reject) => {
        const finish = (error) => {
          clearTimeout(timer)
          this.cancelAuth = null
          if (error) reject(error)
          else resolve()
        }
        const timer = setTimeout(() => finish(new Error('Home Assistant authentication timed out')), 10000)
        this.cancelAuth = finish

        ws.onmessage = ({ data }) => {
          if (this.ws !== ws) return
          let msg
          try {
            msg = JSON.parse(data)
          } catch {
            return
          }
          if (msg.type === 'auth_required') {
            ws.send(JSON.stringify({ type: 'auth', access_token: accessToken }))
          } else if (msg.type === 'auth_ok') {
            finish()
          } else if (msg.type === 'auth_invalid') {
            finish(new Error('Invalid Home Assistant token'))
          } else if (msg.type === 'result' || msg.type === 'pong') {
            this.pending.get(msg.id)?.(null, msg)
          } else if (msg.type === 'event' && msg.event?.event_type === 'state_changed') {
            const change = { ...msg.event.data, time_fired: msg.event.time_fired }
            if (bufferedChanges) bufferedChanges.push(change)
            else this.onStateChange?.(change)
          }
        }

        ws.onclose = () => {
          if (this.ws !== ws) return
          const wasConnected = this.connected
          this.closeSocket(new Error('Connection to Home Assistant closed'))
          if (wasConnected) this.scheduleReconnect()
        }
      })

      await this.request({ type: 'subscribe_events', event_type: 'state_changed' })
      const states = await this.request({ type: 'get_states' })
      if (this.ws !== ws) throw new Error('Connection to Home Assistant closed')

      const snapshot = new Map(states.map((entity) => [entity.entity_id, entity]))
      for (const change of bufferedChanges) {
        if (!change?.entity_id) continue
        const current = snapshot.get(change.entity_id)
        if (current?.last_updated && change.time_fired && Date.parse(current.last_updated) > Date.parse(change.time_fired)) continue
        if (change.new_state) snapshot.set(change.entity_id, change.new_state)
        else snapshot.delete(change.entity_id)
      }
      bufferedChanges = null
      this.connected = true
      this.onStates?.([...snapshot.values()])
      this.onStatus?.(true)
      this.heartbeat = setInterval(() => {
        this.send({ type: 'ping' }).catch((error) => {
          if (this.ws !== ws) return
          this.closeSocket(error)
          this.scheduleReconnect()
        })
      }, 30000)
    } catch (error) {
      if (this.ws === ws) this.closeSocket(error)
      throw error
    }
  }

  scheduleReconnect() {
    if (this.stopped || this.reconnectTimer) return
    this.reconnectTimer = setTimeout(async () => {
      this.reconnectTimer = null
      try {
        await this.connect()
      } catch {
        this.scheduleReconnect()
      }
    }, 5000)
  }

  closeSocket(error) {
    clearInterval(this.heartbeat)
    this.heartbeat = null
    const ws = this.ws
    this.ws = null
    const wasConnected = this.connected
    this.connected = false
    this.cancelAuth?.(error)
    for (const finish of this.pending.values()) finish(error)
    if (ws && ws.readyState < WebSocket.CLOSING) ws.close()
    if (wasConnected) this.onStatus?.(false)
  }

  send(msg) {
    return new Promise((resolve, reject) => {
      if (this.ws?.readyState !== WebSocket.OPEN) {
        reject(new Error('Home Assistant is disconnected'))
        return
      }
      const id = this.msgId++
      const finish = (error, response) => {
        clearTimeout(timer)
        this.pending.delete(id)
        if (error) reject(error)
        else resolve(response)
      }
      const timer = setTimeout(() => finish(new Error('Home Assistant request timed out')), 10000)
      this.pending.set(id, finish)
      try {
        this.ws.send(JSON.stringify({ ...msg, id }))
      } catch (error) {
        finish(error)
      }
    })
  }

  async request(message) {
    const response = await this.send(message)
    if (!response.success) throw new Error(response.error?.message || 'Home Assistant request failed')
    return response.result
  }

  getConfig() {
    return this.request({ type: 'get_config' })
  }

  callService(domain, service, data, target, { returnResponse = false } = {}) {
    if (!this.connected) throw new Error('Home Assistant is disconnected')
    return this.request({
      type: 'call_service', domain, service, service_data: data, target,
      ...(returnResponse ? { return_response: true } : {}),
    })
  }

  getAreaRegistry() {
    return this.request({ type: 'config/area_registry/list' })
  }

  getEntityRegistry() {
    return this.request({ type: 'config/entity_registry/list' })
  }

  async automationRequest(path, method, data) {
    if (!this.connected) throw new Error('Home Assistant is disconnected')
    const accessToken = typeof this.token === 'function' ? await this.token() : this.token
    if (!this.connected) throw new Error('Home Assistant is disconnected')
    let response
    const options = {
      method,
      headers: {
        Authorization: 'Bearer ' + accessToken,
        ...(data ? { 'Content-Type': 'application/json' } : {}),
      },
      body: data ? JSON.stringify(data) : undefined,
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
    }
    try {
      if (import.meta.env?.DEV && /^(?:localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)) {
        const key = path.split('/').at(-1)
        response = await fetch('/__hapanel_automation/' + key, {
          ...options,
          headers: { ...options.headers, 'X-HAPanel-Server': this.baseUrl },
        })
      }
      if (!response || response.status === 421) {
        response = await fetch(this.baseUrl + path, options)
      }
    } catch (error) {
      if (error.name === 'TimeoutError') {
        throw new Error('Home Assistant did not respond to the automation request in time.')
      }
      const panelOrigin = globalThis.location?.origin
      if (panelOrigin && panelOrigin !== new URL(this.baseUrl).origin) {
        throw new Error(`Could not reach the Home Assistant automation API. Allow ${panelOrigin} in Home Assistant’s CORS settings and check that the server is reachable.`)
      }
      throw new Error('Could not reach the Home Assistant automation API. Check the server address and connection.')
    }
    const result = await response.json().catch(() => null)
    if (method === 'GET' && response.status === 404 && result?.message === 'Resource not found') return null
    if ([401, 403].includes(response.status)) throw new Error('Editing schedules requires a Home Assistant administrator token')
    if (!response.ok || !result) throw new Error(result?.message || 'Home Assistant automation API returned HTTP ' + response.status)
    return result
  }

  getSchedule(entityId) {
    return getSchedule(this.automationRequest.bind(this), entityId)
  }

  saveSchedule(entityId, points, previous, dimmable) {
    return saveSchedule(this.automationRequest.bind(this), entityId, points, previous, dimmable)
  }

  disconnect() {
    this.stopped = true
    clearTimeout(this.reconnectTimer)
    this.reconnectTimer = null
    this.closeSocket(new Error('Disconnected from Home Assistant'))
    this.token = null
  }
}
