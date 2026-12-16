// One room connection: authentication, heartbeat and bounded reconnect.
import { LIMITS } from '../../../shared/contracts/limits'
import { CLOSE, ServerEventSchema, type ClientEvent, type ServerEvent } from '../../../shared/contracts/ws'
import type { Phase } from '../../entities/room/model'


export interface SocketLike {
  onopen: (() => void) | null
  onmessage: ((event: { data: unknown }) => void) | null
  onclose: ((event: { code: number }) => void) | null
  send(data: string): void
  close(): void
}

/** After these codes another attempt cannot succeed or would steal the slot back. */
const FINAL: Record<number, Phase> = { [CLOSE.auth]: 'unauthorized', [CLOSE.expired]: 'expired', [CLOSE.replaced]: 'replaced' }

export function createRoomSocket(options: {
  url: string
  auth: { roomId: string, token: string }
  onEvent: (event: ServerEvent) => void
  onPhase: (phase: Phase) => void
  createSocket?: (url: string) => SocketLike
}) {
  const create = options.createSocket ?? ((url: string) => new WebSocket(url) as unknown as SocketLike)
  let socket: SocketLike | null = null
  let retryTimer: ReturnType<typeof setTimeout> | undefined
  let heartbeat: ReturnType<typeof setInterval> | undefined
  let attempts = 0
  let joined = false
  let lastSeen = 0

  function detach() {
    clearTimeout(retryTimer)
    retryTimer = undefined
    clearInterval(heartbeat)
    joined = false
    if (!socket) return
    socket.onopen = socket.onmessage = socket.onclose = null
    socket.close()
    socket = null
  }

  function lost(code?: number) {
    detach()
    const final = code === undefined ? undefined : FINAL[code]
    if (final) return options.onPhase(final)
    if (attempts >= LIMITS.reconnectAttempts) return options.onPhase('offline')
    options.onPhase('reconnecting')
    retryTimer = setTimeout(connect, Math.min(1000 * 2 ** attempts++, LIMITS.reconnectMaxDelayMs))
  }

  function beat() {
    // The browser may never report a dead network, so silence ends the connection.
    if (Date.now() - lastSeen > LIMITS.idleMs) return lost()
    if (joined) socket?.send(JSON.stringify({ type: 'ping' } satisfies ClientEvent))
  }

  function connect() {
    detach()
    const current = create(options.url)
    socket = current
    lastSeen = Date.now()
    heartbeat = setInterval(beat, LIMITS.pingMs)
    current.onopen = () => current.send(JSON.stringify({ type: 'auth', ...options.auth } satisfies ClientEvent))
    current.onclose = event => lost(event.code)
    current.onmessage = (raw) => {
      lastSeen = Date.now()
      let data: unknown
      try {
        data = JSON.parse(String(raw.data))
      }
      catch {
        return
      }
      const event = ServerEventSchema.safeParse(data).data
      if (!event || event.type === 'pong') return
      if (event.type === 'room:joined') {
        attempts = 0
        joined = true
        options.onPhase('online')
      }
      options.onEvent(event)
    }
  }

  return {
    start() {
      options.onPhase('connecting')
      connect()
    },
    /** False when the event could not be handed to a joined connection. */
    send(event: ClientEvent): boolean {
      if (!joined || !socket) return false
      socket.send(JSON.stringify(event))
      return true
    },
    drop() {
      if (socket) lost()
    },
    /** The network is back: skip the current wait without granting new attempts. */
    resume() {
      if (retryTimer !== undefined && !socket) connect()
    },
    /** Asked for by the person, so the attempts start over. */
    retry() {
      attempts = 0
      options.onPhase('reconnecting')
      connect()
    },
    stop: detach,
  }
}
