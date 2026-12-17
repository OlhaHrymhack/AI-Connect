import type { Signal } from '../../../shared/contracts/ws'

export function createSignaling(pc: RTCPeerConnection, role: 'host' | 'guest', send: (event: Signal) => void) {
  const pending: RTCIceCandidateInit[] = []
  let ready = false
  let closed = false
  let queue = Promise.resolve()

  async function apply(event: Signal) {
    if (closed) return
    if (event.type === 'rtc:ice-candidate') {
      if (ready) await pc.addIceCandidate(event.candidate)
      else if (pending.length < 128) pending.push(event.candidate)
      return
    }
    const offer = event.type === 'rtc:offer'
    if (ready || offer !== (role === 'guest')) return
    await pc.setRemoteDescription({ type: offer ? 'offer' : 'answer', sdp: event.sdp })
    ready = true
    for (const candidate of pending.splice(0)) {
      if (closed) return
      await pc.addIceCandidate(candidate).catch(() => {})
    }
    if (offer && !closed) {
      const answer = await pc.createAnswer()
      await pc.setLocalDescription(answer)
      if (!closed && answer.sdp) send({ type: 'rtc:answer', sdp: answer.sdp })
    }
  }

  return {
    async start() {
      if (role !== 'host' || closed) return
      const offer = await pc.createOffer()
      await pc.setLocalDescription(offer)
      if (!closed && offer.sdp) send({ type: 'rtc:offer', sdp: offer.sdp })
    },
    receive(event: Signal) {
      const next = queue.then(() => apply(event))
      queue = next.catch(() => {})
      return next
    },
    close() {
      closed = true
      pending.length = 0
    },
  }
}
