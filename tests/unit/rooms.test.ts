import { describe, expect, it } from 'vitest'
import { createRateLimiter } from '../../server/services/rateLimit'
import { createRoomApi } from '../../server/services/roomApi'
import { createRoomStore } from '../../server/services/rooms'
import { LIMITS } from '../../shared/contracts/limits'
import type { RoomAccess } from '../../shared/contracts/rest'

const ORIGIN = 'https://app.example.com'
const person = { name: 'Olena', language: 'uk' } as const

function setup() {
  let time = 1_000_000
  const now = () => time
  const store = createRoomStore(now)
  const api = createRoomApi({ store, now, allowedOrigin: () => ORIGIN })
  const request = (body: unknown = person, extra: { origin?: string | null, ip?: string } = {}) => ({
    origin: extra.origin === undefined ? ORIGIN : extra.origin,
    ip: extra.ip ?? '1.1.1.1',
    body: typeof body === 'string' || body === null ? body : JSON.stringify(body),
  })
  const create = (ip?: string) => api.create(request(person, { ip })).body as RoomAccess
  return { store, api, request, create, advance: (ms: number) => { time += ms } }
}

describe('create', () => {
  it('returns an unguessable room, a 256-bit token and the expiry', () => {
    const { api, request, create } = setup()
    const response = api.create(request())
    expect(response.status).toBe(201)
    const access = response.body as RoomAccess
    expect(access.roomId).toMatch(/^[a-z2-7]{12}$/) // 60 bits
    expect(Buffer.from(access.token, 'base64url')).toHaveLength(32)
    expect(access.expiresAt).toBe(1_000_000 + LIMITS.roomTtlMs)
    expect(create().roomId).not.toBe(access.roomId)
  })

  it('defaults consent to off', () => {
    const { store, create } = setup()
    const access = create()
    expect(store.authenticate(access.roomId, access.token)?.participant.consentToAi).toBe(false)
  })

  it.each([
    [{ name: '', language: 'uk' }],
    [{ name: '   ', language: 'uk' }],
    [{ name: 'x'.repeat(41), language: 'uk' }],
    [{ name: 'Olena', language: 'de' }],
    ['{not json'],
    [null],
    [JSON.stringify({ name: 'a', language: 'uk', pad: 'x'.repeat(LIMITS.maxBodyBytes) })],
  ])('rejects invalid input %#', (body) => {
    const { api, request, store } = setup()
    expect(api.create(request(body))).toMatchObject({ status: 400, body: { code: 'INVALID' } })
    expect(store.size()).toBe(0)
  })

  it.each([null, 'https://evil.example'])('rejects origin %s', (origin) => {
    const { api, request, store } = setup()
    expect(api.create(request(person, { origin }))).toMatchObject({ status: 403, body: { code: 'FORBIDDEN_ORIGIN' } })
    expect(store.size()).toBe(0)
  })

  it('limits creation per IP and by the number of live rooms', () => {
    const { api, request, advance } = setup()
    for (let i = 0; i < LIMITS.createPerIp; i++) expect(api.create(request()).status).toBe(201)
    expect(api.create(request())).toMatchObject({ status: 429, body: { code: 'RATE_LIMITED' } })
    advance(LIMITS.createWindowMs)
    expect(api.create(request()).status).toBe(201)

    const fresh = setup()
    for (let i = 0; i < LIMITS.maxLiveRooms; i++) fresh.create(`ip-${i}`)
    expect(fresh.api.create(fresh.request(person, { ip: 'new' })).status).toBe(429)
    fresh.advance(LIMITS.roomTtlMs)
    expect(fresh.api.create(fresh.request(person, { ip: 'new' })).status).toBe(201)
  })
})

describe('join', () => {
  it('admits a second participant and refuses a third', () => {
    const { api, request, create, store } = setup()
    const host = create()
    const guest = api.join(host.roomId, request({ name: 'John', language: 'en' }))
    expect(guest.status).toBe(200)
    expect((guest.body as RoomAccess).token).not.toBe(host.token)
    expect(api.join(host.roomId, request())).toMatchObject({ status: 403, body: { code: 'ROOM_FULL' } })
    expect(store.get(host.roomId)?.participants).toHaveLength(2)
  })

  it('reports unknown and malformed rooms as not found', () => {
    const { api, request } = setup()
    for (const id of ['aaaaaaaaaaaa', '../../etc', ''])
      expect(api.join(id, request())).toMatchObject({ status: 404, body: { code: 'ROOM_NOT_FOUND' } })
  })

  it('checks origin and limits attempts per IP', () => {
    const { api, request, create } = setup()
    const { roomId } = create()
    expect(api.join(roomId, request(person, { origin: null })).status).toBe(403)
    for (let i = 0; i < LIMITS.joinPerIp; i++) api.join(roomId, request(person, { ip: 'x' }))
    expect(api.join(roomId, request(person, { ip: 'x' }))).toMatchObject({ status: 429 })
  })
})

describe('tokens and lifetime', () => {
  it('a token opens only its own room', () => {
    const { store, create } = setup()
    const a = create()
    const b = create()
    expect(store.authenticate(a.roomId, a.token)).not.toBeNull()
    expect(store.authenticate(b.roomId, a.token)).toBeNull()
    expect(store.authenticate(a.roomId, '')).toBeNull()
  })

  it('the room disappears after 60 minutes', () => {
    const { store, create, advance, api, request } = setup()
    const access = create()
    advance(LIMITS.roomTtlMs - 1)
    expect(store.get(access.roomId)).toBeDefined()
    advance(1)
    expect(store.authenticate(access.roomId, access.token)).toBeNull()
    expect(api.join(access.roomId, request()).status).toBe(404)
    expect(store.size()).toBe(0)
  })

  it('sweeps expired rooms from memory', () => {
    const { store, create, advance } = setup()
    create()
    advance(LIMITS.roomTtlMs)
    store.sweep()
    expect(store.size()).toBe(0)
  })
})

describe('rate limiter', () => {
  it('uses a sliding window per key', () => {
    let time = 0
    const limiter = createRateLimiter(2, 100, () => time)
    expect([limiter.take('a'), limiter.take('a'), limiter.take('a'), limiter.take('b')]).toEqual([true, true, false, true])
    time = 100
    expect(limiter.take('a')).toBe(true)
  })
})
