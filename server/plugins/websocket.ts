/**
 * All WebSocket handling is registered server-wide, not as a route. h3 accepts an upgrade
 * on any path and picks route hooks with its own URL parser, so checks placed on a route
 * can be skipped with a crafted path or Host header. These hooks run for every socket.
 */
import { LIMITS } from '../../shared/contracts/limits'
import { isAllowedOrigin } from '../utils/origin'
import { isSocketPath } from '../utils/socketPath'

/** A peer that ignores the close frame must not keep its TCP connection. */
const CLOSE_GRACE_MS = 1000

export default defineNitroPlugin((nitro) => {
  const hooks = {
    upgrade(request) {
      // Tidiness only: the security checks below do not depend on the path.
      if (!isSocketPath(request.url)) return new Response(null, { status: 404 })
      if (!isAllowedOrigin(request.headers.get('origin'), useRuntimeConfig().allowedOrigin))
        return new Response(null, { status: 403 })
    },
    open(peer) {
      realtime.open({
        id: peer.id,
        send: data => peer.send(data),
        close: (code, reason) => {
          peer.close(code, reason)
          setTimeout(() => peer.terminate(), CLOSE_GRACE_MS).unref()
        },
      })
    },
    message(peer, message) {
      realtime.message(peer.id, message.text())
    },
    close(peer) {
      realtime.closed(peer.id)
    },
    error(peer) {
      realtime.closed(peer.id)
    },
  } satisfies Parameters<typeof defineWebSocketHandler>[0]

  const options = nitro.h3App.options as { websocket?: object }
  options.websocket = { serverOptions: { maxPayload: LIMITS.maxFrameBytes }, hooks }
})
