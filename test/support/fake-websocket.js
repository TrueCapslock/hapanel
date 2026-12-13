// A scripted Home Assistant WebSocket. Each handler answers one request type:
//   a value or function -> successful result, a thrown error -> failed result, 'silent' -> no answer.
// `auth` decides the reply to the auth message ('auth_ok' by default, 'silent' for none).

export function installFakeWebSocket(handlers = {}) {
  const sockets = []

  class FakeWebSocket {
    static OPEN = 1
    static CLOSING = 2

    constructor(url) {
      this.url = url
      this.readyState = 1
      this.sent = []
      sockets.push(this)
      queueMicrotask(() => this.receive({ type: 'auth_required' }))
    }

    receive(message) {
      if (this.readyState !== 1) return
      this.onmessage?.({ data: typeof message === 'string' ? message : JSON.stringify(message) })
    }

    reply(message) {
      queueMicrotask(() => this.receive(message))
    }

    send(raw) {
      if (this.readyState !== 1) throw new Error('Socket is closed')
      const message = JSON.parse(raw)
      this.sent.push(message)
      if (message.type === 'auth') {
        const answer = typeof handlers.auth === 'function' ? handlers.auth(message) : handlers.auth ?? 'auth_ok'
        if (answer !== 'silent') this.reply({ type: answer })
        return
      }
      if (!message.id) return
      const handler = handlers[message.type]
      if (handler === 'silent') return
      if (message.type === 'ping') {
        this.reply({ type: 'pong', id: message.id, success: true })
        return
      }
      try {
        const result = typeof handler === 'function' ? handler(message) : handler
        this.reply({ type: 'result', id: message.id, success: true, result: result ?? (message.type === 'get_states' ? [] : null) })
      } catch (error) {
        this.reply({ type: 'result', id: message.id, success: false, error: error.message ? { message: error.message } : undefined })
      }
    }

    close() {
      if (this.readyState === 3) return
      this.readyState = 3
      this.onclose?.()
    }

    get types() {
      return this.sent.map((message) => message.type)
    }
  }

  const original = globalThis.WebSocket
  globalThis.WebSocket = FakeWebSocket
  return {
    sockets,
    handlers,
    get last() { return sockets.at(-1) },
    restore() { globalThis.WebSocket = original },
  }
}
