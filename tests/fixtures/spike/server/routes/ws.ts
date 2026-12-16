import { isAllowedOrigin } from '../../../../../server/utils/origin'

export default defineWebSocketHandler({
  upgrade(request) {
    if (!isAllowedOrigin(request.headers.get('origin'), 'https://allowed.example'))
      return new Response(null, { status: 403 })
  },
  open(peer) {
    peer.send('open')
  },
})
