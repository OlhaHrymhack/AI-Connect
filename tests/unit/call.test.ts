import { expect, it, vi } from 'vitest'
import { createIceServers } from '../../server/services/ice'
import { createSignaling } from '../../src/features/call/signaling'

it('buffers early ICE, then applies it in order and answers only as guest', async () => {
  const pc = {
    setRemoteDescription: vi.fn(), addIceCandidate: vi.fn(async () => {}),
    createAnswer: vi.fn(async () => ({ type: 'answer', sdp: 'answer' })),
    setLocalDescription: vi.fn(),
  }
  const send = vi.fn()
  const signaling = createSignaling(pc as unknown as RTCPeerConnection, 'guest', send)
  const ice = (candidate: string) => ({ type: 'rtc:ice-candidate' as const, candidate: { candidate } })
  await signaling.receive(ice('first'))
  expect(pc.addIceCandidate).not.toHaveBeenCalled()
  await signaling.receive({ type: 'rtc:offer', sdp: 'offer' })
  await signaling.receive(ice('second'))
  expect(pc.addIceCandidate.mock.calls).toEqual([[{ candidate: 'first' }], [{ candidate: 'second' }]])
  expect(send).toHaveBeenCalledWith({ type: 'rtc:answer', sdp: 'answer' })
})

const config = { turnKeyId: 'test-id', turnApiToken: 'test-secret' }
const stun = [{ urls: ['stun:stun.cloudflare.com:3478'] }]
it('requests short-lived credentials and only forwards approved fields', async () => {
  const turn = { urls: ['turn:turn.cloudflare.com:3478?transport=udp'], username: 'temp', credential: 'password' }
  const api = vi.fn(async (_url: string, _init: RequestInit) =>
    Response.json({ iceServers: [...stun, { ...turn, private: config.turnApiToken }] }))
  const servers = await createIceServers(config, api)
  expect(servers).toEqual([...stun, turn])
  expect(JSON.parse(String(api.mock.calls[0]![1].body))).toEqual({ ttl: 3600 })
  expect(api.mock.calls[0]![1].headers).toMatchObject({ Authorization: 'Bearer test-secret' })
})

it('falls back to STUN without config or on malformed, failed or leaked credentials', async () => {
  const api = vi.fn(async () => { throw new Error('offline') })
  expect(await createIceServers({ ...config, turnKeyId: '' }, api)).toEqual(stun)
  expect(api).not.toHaveBeenCalled()
  expect(await createIceServers(config, api)).toEqual(stun)
  for (const response of [Response.json({}), new Response(null, { status: 503 }),
    Response.json({ iceServers: [{ urls: ['turn:turn.cloudflare.com:3478'], username: 'tmp', credential: config.turnApiToken }] })])
    expect(await createIceServers(config, async () => response)).toEqual(stun)
})
