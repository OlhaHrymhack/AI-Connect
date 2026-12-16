import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useWebRtc } from '../../src/features/call/useWebRtc'

class Peer {
  connectionState = 'new'
  iceConnectionState = 'new'
  onconnectionstatechange: (() => void) | null = null
  oniceconnectionstatechange: (() => void) | null = null
  close = vi.fn()
  addTrack = vi.fn()
  addTransceiver = vi.fn()
}
const track = (kind: string) => ({ kind, readyState: 'live', enabled: true, stop: vi.fn(), onended: null as (() => void) | null })
const stream = () => {
  const tracks = [track('audio'), track('video')]
  return { tracks, getTracks: () => tracks }
}
let peers: Peer[]
beforeEach(() => {
  vi.useFakeTimers()
  peers = []
  vi.stubGlobal('RTCPeerConnection', class extends Peer {
    constructor() {
      super()
      peers.push(this)
    }
  })
  vi.stubGlobal('MediaStream', class { getTracks() { return [] } })
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

function join(call: ReturnType<typeof useWebRtc>) {
  const self = { id: 'me', name: 'Guest', role: 'guest', language: 'uk', online: true, consentToAi: false } as const
  call.receive({
    type: 'room:joined', self, participants: [self, { ...self, id: 'other', role: 'host' }],
    iceServers: [], messages: [], expiresAt: 100,
  }, vi.fn())
  return peers.at(-1)!
}

it('expires only the current attempt after 15 seconds and handles ICE failure immediately', () => {
  const call = useWebRtc(false)
  const first = join(call)
  vi.advanceTimersByTime(14999)
  expect(call.state.value).toBe('connecting')
  vi.advanceTimersByTime(1)
  expect(call.state.value).toBe('failed')
  expect(first.close).toHaveBeenCalledOnce()
  const next = join(call)
  next.connectionState = 'connected'
  next.onconnectionstatechange?.()
  vi.advanceTimersByTime(30000)
  expect(call.state.value).toBe('connected')
  next.iceConnectionState = 'failed'
  next.oniceconnectionstatechange?.()
  expect(call.state.value).toBe('failed')
  expect(next.close).toHaveBeenCalledOnce()
})

it('stops tracks and timers once and ignores callbacks from a closed connection', async () => {
  const media = stream()
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: async () => media } })
  const call = useWebRtc(false)
  await call.prepare()
  const pc = join(call)
  const stale = pc.onconnectionstatechange
  call.toggle('audio')
  expect(media.tracks[0]!.enabled).toBe(false)
  expect(call.enabled.value.audio).toBe(false)
  call.stopMedia()
  call.stopMedia()
  pc.connectionState = 'connected'
  stale?.()
  expect(call.state.value).toBe('waiting')
  expect(pc.close).toHaveBeenCalledOnce()
  for (const t of media.tracks) expect(t.stop).toHaveBeenCalledOnce()
  expect(vi.getTimerCount()).toBe(0)
})

it('releases media granted after the user left', async () => {
  const media = stream()
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: async () => media } })
  const call = useWebRtc(false)
  const pending = call.prepare()
  call.stopMedia()
  await pending
  expect(call.local.value).toBeNull()
  for (const t of media.tracks) expect(t.stop).toHaveBeenCalledOnce()
})

it('applies the previous mute and camera choices before attaching new tracks', async () => {
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: async () => stream() } })
  const call = useWebRtc(false)
  await call.prepare()
  call.toggle('audio')
  call.toggle('video')
  call.stopMedia()
  await call.prepare()
  const pc = join(call)
  expect(pc.addTrack.mock.calls.map(([t]) => t.enabled)).toEqual([false, false])
  call.stopMedia()
})
