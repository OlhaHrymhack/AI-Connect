// The room connection with its outbox and browser network events, free of the UI framework.
import { LIMITS } from '../../../shared/contracts/limits'
import type { ServerEvent, Signal } from '../../../shared/contracts/ws'
import type { Phase, RoomState } from '../../entities/room/model'
import { createRoomSocket, type SocketLike } from './socket'

export function createRoomController(options: {
  url: string
  auth: { roomId: string, token: string }
  state: () => RoomState
  apply: (event: ServerEvent) => void
  onMediaEvent?: (event: ServerEvent, send: (signal: Signal) => void) => void
  onPhase: (phase: Phase) => void
  network: EventTarget
  createSocket?: (url: string) => SocketLike
}) {
  let resendTimer: ReturnType<typeof setTimeout> | undefined

  const socket = createRoomSocket({
    url: options.url,
    auth: options.auth,
    createSocket: options.createSocket,
    onPhase: options.onPhase,
    onEvent: (event) => {
      options.onMediaEvent?.(event, signal => socket.send(signal))
      if (event.type.startsWith('rtc:')) return
      options.apply(event)
      if (event.type === 'room:joined') flush()
      // A rejected frame is not named, so everything unconfirmed goes again; the server drops repeats.
      if (event.type === 'error' && event.code === 'RATE_LIMITED') {
        clearTimeout(resendTimer)
        resendTimer = setTimeout(flush, LIMITS.eventWindowMs)
      }
    },
  })

  function flush() {
    for (const item of options.state().pending) socket.send({ type: 'chat:send', ...item })
  }

  const onOffline = () => socket.drop()
  const onOnline = () => socket.resume()

  return {
    start() {
      options.network.addEventListener('offline', onOffline)
      options.network.addEventListener('online', onOnline)
      socket.start()
    },
    stop() {
      clearTimeout(resendTimer)
      options.network.removeEventListener('offline', onOffline)
      options.network.removeEventListener('online', onOnline)
      socket.stop()
    },
    send(text: string, voice = false) {
      const state = options.state()
      const author = state.participants.find(p => p.id === state.selfId)
      const item = {
        clientMessageId: crypto.randomUUID(), text,
        consentVersion: author?.consentToAi ? author.consentVersion : undefined,
        ...(voice ? { voice: true } : {}),
      }
      options.state().pending.push(item)
      socket.send({ type: 'chat:send', ...item })
    },
    setConsent: (consentToAi: boolean) => socket.send({ type: 'consent:update', consentToAi }),
    retry: () => socket.retry(),
  }
}
