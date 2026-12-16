import type { IceServer, PublicParticipant, ServerEvent, Signal } from '../../../shared/contracts/ws'
import { createSignaling } from './signaling'

export function useWebRtc() {
  const local = shallowRef<MediaStream | null>(null)
  const remote = shallowRef<MediaStream | null>(null)
  const connection = shallowRef<RTCPeerConnection | null>(null)
  const relay = useRoute().query.relay === '1'
  let signaling: ReturnType<typeof createSignaling> | undefined
  let self: PublicParticipant | undefined
  let servers: IceServer[] = []
  let disposed = false

  async function prepare() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true })
      if (disposed) stream.getTracks().forEach(track => track.stop())
      else local.value = stream
    }
    catch {
      // Permission denied or no device: join for chat and receive-only media.
    }
  }

  function disconnect() {
    signaling?.close()
    signaling = undefined
    connection.value?.close()
    connection.value = null
    remote.value = null
  }

  function connect(send: (event: Signal) => void) {
    disconnect()
    if (!self || disposed) return
    const pc = new RTCPeerConnection({ iceServers: servers, iceTransportPolicy: relay ? 'relay' : 'all' })
    connection.value = pc
    const stream = new MediaStream()
    pc.ontrack = ({ track }) => {
      if (connection.value !== pc) return
      stream.addTrack(track)
      remote.value = stream
    }
    pc.onicecandidate = ({ candidate }) => {
      if (connection.value === pc && candidate)
        send({ type: 'rtc:ice-candidate', candidate: { ...candidate.toJSON(), candidate: candidate.candidate } })
    }
    if (local.value) {
      const media = local.value
      media.getTracks().forEach(track => pc.addTrack(track, media))
    }
    else {
      for (const kind of ['audio', 'video']) pc.addTransceiver(kind, { direction: 'recvonly' })
    }
    signaling = createSignaling(pc, self.role, send)
    void signaling.start().catch(() => { if (connection.value === pc) disconnect() })
  }

  function receive(event: ServerEvent, send: (event: Signal) => void) {
    try {
      switch (event.type) {
        case 'room:joined':
          self = event.self
          servers = event.iceServers
          if (event.participants.some(p => p.id !== event.self.id && p.online)) connect(send)
          break
        case 'room:participant-joined':
          if (event.participant.id !== self?.id) connect(send)
          break
        case 'room:participant-left':
          disconnect()
          break
        case 'rtc:offer':
        case 'rtc:answer':
        case 'rtc:ice-candidate':
          void signaling?.receive(event).catch(() => {})
      }
    }
    catch {
      // A browser without working WebRTC can still use chat.
      disconnect()
    }
  }

  function stopMedia() {
    disconnect()
    local.value?.getTracks().forEach(track => track.stop())
    local.value = null
  }

  onBeforeUnmount(() => {
    disposed = true
    stopMedia()
  })

  return { local, remote, prepare, receive, disconnect, stopMedia }
}
