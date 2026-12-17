import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRealtime, type Connection } from '../../server/services/realtime'
import { createRoomStore } from '../../server/services/rooms'
import { isSocketPath } from '../../server/utils/socketPath'
import { LIMITS } from '../../shared/contracts/limits'
import { ServerEventSchema, type IceServer, type ServerEvent } from '../../shared/contracts/ws'

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { vi.useRealTimers() })

let sequence = 0
function setup(iceServers?: () => Promise<IceServer[]>) {
  const store = createRoomStore()
  const realtime = createRealtime({ store, iceServers })

  const socket = () => {
    const events: ServerEvent[] = []
    const closed: number[] = []
    const connection: Connection = {
      id: `c${++sequence}`,
      send: data => events.push(ServerEventSchema.parse(JSON.parse(data))),
      close: code => closed.push(code),
    }
    realtime.open(connection)
    const send = (event: unknown) => realtime.message(connection.id, typeof event === 'string' ? event : JSON.stringify(event))
    const of = <T extends ServerEvent['type']>(type: T) =>
      events.filter((e): e is Extract<ServerEvent, { type: T }> => e.type === type)
    return { connection, events, closed, send, of, drop: () => realtime.closed(connection.id) }
  }

  const room = (consentToAi = false) => {
    const host = store.create({ name: 'Olena', language: 'uk', consentToAi })!
    const guest = store.join(host.room.id, { name: 'John', language: 'en', consentToAi: false }) as typeof host
    const enter = (who: typeof host) => {
      const s = socket()
      s.send({ type: 'auth', roomId: who.room.id, token: who.participant.token })
      return s
    }
    return { id: host.room.id, host, guest, enter }
  }

  return { store, realtime, socket, room }
}

const chat = (text: string, clientMessageId: string = crypto.randomUUID()) => ({ type: 'chat:send', clientMessageId, text, consentVersion: 0 })

describe('socket path', () => {
  it.each(['http://h/ws', 'https://h:1/ws?x=1'])('accepts %s', (url) => {
    expect(isSocketPath(url)).toBe(true)
  })

  it.each(['http://h/', 'http://h/ws/', 'http://h/ws/x', 'http://h/a/../ws', 'http://h//ws', 'http://h/x?/ws', 'http://h/x/ws'])(
    'refuses %s', (url) => {
      expect(isSocketPath(url)).toBe(false)
    })
})

describe('authentication', () => {
  it('closes with 4001 when auth does not arrive in 5 seconds', () => {
    const { socket } = setup()
    const s = socket()
    vi.advanceTimersByTime(LIMITS.authTimeoutMs - 1)
    expect(s.closed).toEqual([])
    vi.advanceTimersByTime(1)
    expect(s.closed).toEqual([4001])
  })

  it.each([
    chat('hi'),
    { type: 'auth', roomId: 'aaaaaaaaaaaa', token: 'nope' },
    'not json',
  ])('closes with 4001 on a first message that is not a valid auth: %o', (event) => {
    const { socket } = setup()
    const s = socket()
    s.send(event)
    expect(s.closed).toEqual([4001])
    expect(s.events).toEqual([])
  })

  it('does not accept a token of another room', () => {
    const { socket, room } = setup()
    const a = room()
    const b = room()
    const s = socket()
    s.send({ type: 'auth', roomId: b.id, token: a.host.participant.token })
    expect(s.closed).toEqual([4001])
  })

  it('announces joining and leaving, and never sends tokens', () => {
    const { room } = setup()
    const r = room()
    const host = r.enter(r.host)
    expect(host.of('room:joined')[0]).toMatchObject({ self: { id: r.host.participant.id, role: 'host' }, expiresAt: r.host.room.expiresAt })
    const guest = r.enter(r.guest)
    expect(host.of('room:participant-joined')[0]?.participant).toMatchObject({ name: 'John', online: true })
    expect(guest.of('room:joined')[0]?.participants.map(p => p.online)).toEqual([true, true])
    expect(JSON.stringify([host.events, guest.events])).not.toContain(r.host.participant.token)
    guest.drop()
    expect(host.of('room:participant-left')[0]?.participantId).toBe(r.guest.participant.id)
  })

  it('replaces the older connection of the same participant and keeps the slot', () => {
    const { room, store } = setup()
    const r = room()
    const host = r.enter(r.host)
    const first = r.enter(r.guest)
    const second = r.enter(r.guest)
    expect(first.closed).toEqual([4009])
    expect(store.get(r.id)?.participants).toHaveLength(2)
    expect(host.of('room:participant-left')).toHaveLength(1)
    expect(host.of('room:participant-joined')).toHaveLength(2)

    first.drop() // the late close of the replaced socket must not take the new one offline
    expect(host.of('room:participant-left')).toHaveLength(1)
    host.send(chat('hi'))
    expect(second.of('chat:message')).toHaveLength(1)
  })
})

describe('chat', () => {
  it('delivers to both and takes the sender from the connection', () => {
    const { room } = setup()
    const r = room(true)
    const host = r.enter(r.host)
    const guest = r.enter(r.guest)
    host.send({ ...chat('Привіт'), senderId: r.guest.participant.id, roomId: 'x', aiAllowed: false, lang: 'en' })
    for (const s of [host, guest])
      expect(s.of('chat:message')[0]?.message).toMatchObject({ senderId: r.host.participant.id, text: 'Привіт', lang: 'uk', aiAllowed: true })
  })

  it('accepts 1 to 1000 characters only', () => {
    const { room } = setup()
    const r = room()
    const host = r.enter(r.host)
    host.send(chat('a'))
    host.send(chat('a'.repeat(1000)))
    for (const text of ['', '   ', 'a'.repeat(1001)]) host.send(chat(text))
    expect(host.of('chat:message')).toHaveLength(2)
    expect(host.of('error').map(e => e.code)).toEqual(['INVALID', 'INVALID', 'INVALID'])
    expect(r.host.room.messages).toHaveLength(2)
  })

  it('does not store a repeated clientMessageId twice, and answers only the sender', () => {
    const { room } = setup()
    const r = room()
    const host = r.enter(r.host)
    const guest = r.enter(r.guest)
    host.send(chat('one', 'same'))
    host.send(chat('one', 'same'))
    guest.send(chat('other sender', 'same'))
    expect(r.host.room.messages).toHaveLength(2)
    expect(guest.of('chat:message')).toHaveLength(2)
    expect(host.of('chat:message')).toHaveLength(3)
  })

  it('acknowledges a retry after history eviction without delivering it again', () => {
    const r = setup().room()
    const host = r.enter(r.host)
    const guest = r.enter(r.guest)
    host.send(chat('one', 'lost-echo'))
    host.drop()
    vi.advanceTimersByTime(LIMITS.eventWindowMs)
    for (let i = 0; i < LIMITS.maxMessages; i++) guest.send(chat(String(i)))
    const again = r.enter(r.host)
    expect(again.of('room:joined')[0]?.messages.some(m => m.clientMessageId === 'lost-echo')).toBe(false)
    again.send(chat('one', 'lost-echo'))
    expect(guest.of('chat:message')).toHaveLength(LIMITS.maxMessages + 1)
    expect(again.of('chat:ack')).toEqual([{ type: 'chat:ack', clientMessageId: 'lost-echo' }])
  })

  it('keeps the last 100 messages', () => {
    const { room } = setup()
    const r = room()
    const host = r.enter(r.host)
    for (let i = 0; i <= LIMITS.maxMessages; i++) {
      if (i % 50 === 0) vi.advanceTimersByTime(LIMITS.eventWindowMs)
      host.send(chat(`m${i}`))
    }
    const again = r.enter(r.host)
    const { messages } = again.of('room:joined')[0]!
    expect(messages).toHaveLength(100)
    expect(messages[0]?.text).toBe('m1')
  })

  it('keeps rooms isolated', () => {
    const { room } = setup()
    const a = room()
    const b = room()
    const inA = a.enter(a.host)
    const inB = b.enter(b.host)
    const before = inB.events.length
    const guest = a.enter(a.guest)
    inA.send(chat('secret'))
    inA.send({ type: 'consent:update', consentToAi: true })
    guest.drop()
    expect(inB.events).toHaveLength(before)
  })

  it('records consent per message at the moment of sending', () => {
    const { room } = setup()
    const r = room()
    const host = r.enter(r.host)
    const guest = r.enter(r.guest)
    host.send(chat('before'))
    host.send({ type: 'consent:update', consentToAi: true })
    host.send(chat('after'))
    expect(guest.of('room:consent-updated')[0]).toMatchObject({ participantId: r.host.participant.id, consentToAi: true })
    expect(r.host.room.messages.map(m => m.aiAllowed)).toEqual([false, true])
  })
})

describe('limits and lifetime', () => {
  it('rejects more than 100 events in 10 seconds', () => {
    const { room } = setup()
    const r = room()
    const host = r.enter(r.host) // the auth message is the first event
    for (let i = 0; i < LIMITS.eventsPerWindow; i++) host.send(chat(`m${i}`))
    expect(host.of('chat:message')).toHaveLength(LIMITS.eventsPerWindow - 1)
    expect(host.of('error')[0]?.code).toBe('RATE_LIMITED')
    vi.advanceTimersByTime(LIMITS.eventWindowMs)
    host.send(chat('later'))
    expect(host.of('chat:message')).toHaveLength(LIMITS.eventsPerWindow)
  })

  it('answers an oversized frame or an unknown event with an error and keeps working', () => {
    const { room } = setup()
    const r = room()
    const host = r.enter(r.host)
    host.send('x'.repeat(LIMITS.maxFrameBytes + 1))
    host.send({ type: 'room:destroy' })
    host.send('{broken')
    host.send('null')
    host.send({ type: 'auth', roomId: r.id, token: r.host.participant.token })
    expect(host.of('error')).toHaveLength(5)
    host.send(chat('still alive'))
    expect(host.of('chat:message')).toHaveLength(1)
  })

  it('answers a flood with a single error', () => {
    const { room } = setup()
    const r = room()
    const host = r.enter(r.host)
    for (let i = 0; i < LIMITS.eventsPerWindow * 3; i++) host.send(chat(`m${i}`))
    expect(host.of('error')).toHaveLength(1)
  })

  it('does not reset the event budget on reconnect', () => {
    const { room } = setup()
    const r = room()
    const first = r.enter(r.host)
    for (let i = 1; i < LIMITS.eventsPerWindow; i++) first.send(chat(`m${i}`))
    expect(r.enter(r.host).closed).toEqual([1013])
    vi.advanceTimersByTime(LIMITS.eventWindowMs)
    expect(r.enter(r.host).closed).toEqual([])
  })

  it('caps sockets that have not authenticated yet', () => {
    const { socket, room } = setup()
    const r = room()
    const host = r.enter(r.host)
    const waiting = Array.from({ length: LIMITS.maxPendingSockets }, socket)
    expect(waiting.flatMap(s => s.closed)).toEqual([])
    expect(socket().closed).toEqual([1013])
    host.send(chat('unaffected'))
    expect(host.of('chat:message')).toHaveLength(1)
    vi.advanceTimersByTime(LIMITS.authTimeoutMs)
    expect(socket().closed).toEqual([])
  })

  it('answers ping and drops a connection that stays silent', () => {
    const { room, realtime } = setup()
    const r = room()
    const host = r.enter(r.host)
    const guest = r.enter(r.guest)
    vi.advanceTimersByTime(LIMITS.idleMs)
    host.send({ type: 'ping' })
    expect(host.of('pong')).toHaveLength(1)
    vi.advanceTimersByTime(1)
    realtime.sweep()
    expect(guest.closed).toEqual([1013])
    expect(host.closed).toEqual([])
    expect(host.of('room:participant-left')).toHaveLength(1)
  })

  it('closes sockets with 4004 and forgets the room after the TTL', () => {
    const { room, realtime, store } = setup()
    const r = room()
    const host = r.enter(r.host)
    const guest = r.enter(r.guest)
    vi.advanceTimersByTime(LIMITS.roomTtlMs)
    realtime.sweep()
    expect(host.closed).toEqual([4004])
    expect(guest.closed).toEqual([4004])
    expect(store.size()).toBe(0)
    host.send(chat('too late'))
    expect(host.of('chat:message')).toHaveLength(0)
  })

  it('closes with 4004 on the first message after expiry, before any sweep', () => {
    const { room } = setup()
    const r = room()
    const host = r.enter(r.host)
    vi.advanceTimersByTime(LIMITS.roomTtlMs)
    host.send(chat('too late'))
    expect(host.closed).toEqual([4004])
  })
})

describe('WebRTC relay', () => {
  const offer = { type: 'rtc:offer', sdp: 'v=0' }
  const answer = { type: 'rtc:answer', sdp: 'v=0' }
  const ice = { type: 'rtc:ice-candidate', candidate: { candidate: 'candidate:1', sdpMid: '0' } }

  it('rejects signaling before auth and prevents impersonation and cross-room routing', () => {
    const { room, socket } = setup()
    const stranger = socket()
    stranger.send(offer)
    expect(stranger.closed).toEqual([4001])
    const a = room()
    const b = room()
    const host = a.enter(a.host)
    const guest = a.enter(a.guest)
    const other = b.enter(b.guest)
    guest.send(offer)
    host.send(answer)
    expect(host.of('rtc:offer')).toHaveLength(0)
    expect(guest.of('rtc:answer')).toHaveLength(0)
    host.send({ ...offer, roomId: b.id })
    guest.send(answer)
    guest.send(ice)
    expect(guest.of('rtc:offer')).toEqual([offer])
    expect(host.of('rtc:answer')).toEqual([answer])
    expect(host.of('rtc:ice-candidate')).toEqual([ice])
    expect(other.of('rtc:offer')).toEqual([])
    expect(host.of('room:joined')[0]?.iceServers[0]?.urls).toContain('stun:stun.cloudflare.com:3478')
  })
})

it('shares a pending TURN request on replacement and never joins the stale socket', async () => {
  const servers = [{ urls: ['turn:turn.cloudflare.com:3478'], username: 'temporary', credential: 'temporary' }]
  const api = vi.fn(async () => servers)
  const r = setup(api).room()
  const first = r.enter(r.host)
  const second = r.enter(r.host)
  await vi.advanceTimersByTimeAsync(0)
  expect(first.closed).toEqual([4009])
  expect(first.of('room:joined')).toEqual([])
  expect(second.of('room:joined')[0]?.iceServers).toEqual(servers)
  expect(api).toHaveBeenCalledTimes(1)
  r.enter(r.guest)
  expect(api).toHaveBeenCalledTimes(2)
})

it('limits failed TURN requests and recovers on a later reconnect', async () => {
  const api = vi.fn(async () => { throw new Error('offline') })
  const r = setup(api).room()
  const first = r.enter(r.host)
  await vi.advanceTimersByTimeAsync(0)
  expect(first.of('room:joined')[0]?.iceServers).toEqual([{ urls: ['stun:stun.cloudflare.com:3478'] }])
  r.enter(r.host)
  expect(api).toHaveBeenCalledTimes(1)
  await vi.advanceTimersByTimeAsync(30001)
  r.enter(r.host)
  expect(api).toHaveBeenCalledTimes(2)
})

it('broadcasts metrics only to authenticated peers in the measured room', () => {
  const { realtime, room } = setup()
  const a = room()
  const b = room()
  const host = a.enter(a.host)
  const guest = a.enter(a.guest)
  const other = b.enter(b.host)
  realtime.publishMetrics(a.host.room)
  expect(host.of('room:metrics')).toHaveLength(1)
  expect(guest.of('room:metrics')).toHaveLength(1)
  expect(other.of('room:metrics')).toHaveLength(0)
})

describe('voice marker', () => {
  it('carries the voice flag to both participants and into the history', () => {
    const { room } = setup()
    const r = room()
    const host = r.enter(r.host)
    const guest = r.enter(r.guest)
    host.send({ ...chat('привіт усім'), voice: true })
    expect(host.of('chat:message').at(-1)?.message.voice).toBe(true)
    expect(guest.of('chat:message').at(-1)?.message.voice).toBe(true)
    const rejoined = r.enter(r.guest)
    expect(rejoined.of('room:joined')[0]?.messages.at(-1)?.voice).toBe(true)
  })

  it('leaves typed messages without the flag', () => {
    const { room } = setup()
    const r = room()
    const host = r.enter(r.host)
    host.send(chat('набрано руками'))
    expect(host.of('chat:message').at(-1)?.message.voice).toBeUndefined()
  })

  it('refuses a flag that is not a boolean and keeps the socket usable', () => {
    const { room } = setup()
    const r = room()
    const host = r.enter(r.host)
    host.send({ ...chat('текст'), voice: 'yes' })
    expect(host.of('chat:message')).toHaveLength(0)
    host.send({ ...chat('другий текст'), voice: false })
    expect(host.of('chat:message')).toHaveLength(1)
  })
})
