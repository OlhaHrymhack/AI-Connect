import { ref, shallowRef } from 'vue'
import type { IceServer, PublicParticipant, ServerEvent, Signal } from '../../../shared/contracts/ws'
import { createSignaling } from './signaling'

export function useWebRtc(relay: boolean) {
  const local = shallowRef<MediaStream | null>(null)
  const remote = shallowRef<MediaStream | null>(null)
  const connection = shallowRef<RTCPeerConnection | null>(null)
  const state = ref<'waiting' | 'connecting' | 'connected' | 'failed'>('waiting')
  const unavailable = ref(false)
  const requested = { audio: true, video: true }
  const enabled = ref({ audio: false, video: false })
  const available = ref({ audio: false, video: false })
  let timeout: ReturnType<typeof setTimeout> | undefined
  let signaling: ReturnType<typeof createSignaling> | undefined
  let self: PublicParticipant | undefined
  let servers: IceServer[] = []
  let generation = 0

  function refresh() {
    for (const kind of ['audio', 'video'] as const) {
      const track = local.value?.getTracks().find(t => t.kind === kind && t.readyState === 'live')
      available.value[kind] = !!track
      enabled.value[kind] = !!track?.enabled
    }
  }

  function toggle(kind: 'audio' | 'video') {
    if (!available.value[kind]) return
    requested[kind] = !enabled.value[kind]
    for (const track of local.value?.getTracks() ?? []) {
      if (track.kind === kind && track.readyState === 'live') track.enabled = requested[kind]
    }
    refresh()
  }

  async function prepare() {
    const current = ++generation
    unavailable.value = false
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true })
      if (current !== generation) return stream.getTracks().forEach(track => track.stop())
      local.value = stream
      for (const track of stream.getTracks()) {
        if (track.kind === 'audio' || track.kind === 'video') track.enabled = requested[track.kind]
        track.onended = () => {
          unavailable.value = true
          refresh()
        }
      }
      refresh()
    }
    catch {
      if (current === generation) unavailable.value = true
    }
  }

  function disconnect() {
    clearTimeout(timeout)
    timeout = undefined
    signaling?.close()
    signaling = undefined
    const pc = connection.value
    connection.value = null
    if (pc) {
      pc.onicecandidate = pc.ontrack = pc.onconnectionstatechange = pc.oniceconnectionstatechange = null
      pc.close()
    }
    remote.value?.getTracks().forEach(track => track.stop())
    remote.value = null
    state.value = 'waiting'
  }

  function fail() {
    disconnect()
    state.value = 'failed'
  }

  function monitor(pc: RTCPeerConnection) {
    const update = () => {
      if (connection.value !== pc) return
      if (pc.iceConnectionState === 'failed' || pc.connectionState === 'failed') return fail()
      if (pc.connectionState === 'connected' && pc.iceConnectionState !== 'disconnected') {
        clearTimeout(timeout)
        timeout = undefined
        state.value = 'connected'
        return
      }
      state.value = 'connecting'
      timeout ??= setTimeout(() => {
        if (connection.value === pc) fail()
      }, 15_000)
    }
    pc.onconnectionstatechange = pc.oniceconnectionstatechange = update
    update()
  }

  function connect(send: (event: Signal) => void) {
    disconnect()
    if (!self) return
    const pc = new RTCPeerConnection({ iceServers: servers, iceTransportPolicy: relay ? 'relay' : 'all' })
    connection.value = pc
    monitor(pc)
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
    void signaling.start().catch(() => { if (connection.value === pc) fail() })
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
      fail()
    }
  }

  function stopMedia() {
    generation++
    disconnect()
    for (const track of local.value?.getTracks() ?? []) {
      track.onended = null
      track.stop()
    }
    local.value = null
    self = undefined
    servers = []
    unavailable.value = false
    refresh()
  }

  return { local, remote, state, unavailable, enabled, available, toggle, prepare, receive, disconnect, stopMedia }
}
