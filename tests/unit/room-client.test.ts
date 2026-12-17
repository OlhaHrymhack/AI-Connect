import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LIMITS } from '../../shared/contracts/limits'
import type { ChatMessage, PublicParticipant, ServerEvent } from '../../shared/contracts/ws'
import { applyServerEvent, createRoomState, roomStatus } from '../../src/entities/room/model'
import type { Phase } from '../../src/entities/room/model'
import { createRoomController } from '../../src/features/messaging/controller'
import { createRoomSocket, type SocketLike } from '../../src/features/messaging/socket'

const person = (id: string, over: Partial<PublicParticipant> = {}): PublicParticipant =>
  ({ id, name: id, language: 'uk', role: 'host', consentToAi: false, online: true, ...over })
const message = (id: string, senderId = 'me', clientMessageId = id): ChatMessage =>
  ({ id, clientMessageId, senderId, text: id, lang: 'uk', aiAllowed: false, translation: { status: 'skipped', reason: 'no_consent' }, sentAt: 0 })
const joined = (participants = [person('me')], messages: ChatMessage[] = []): ServerEvent =>
  ({ type: 'room:joined', iceServers: [], self: participants[0]!, participants, messages, expiresAt: 1 })

describe('room model', () => {
  it('keeps one copy of a message and drops it from the outbox', () => {
    const state = createRoomState()
    applyServerEvent(state, joined())
    state.pending.push({ clientMessageId: 'c1', text: 'hi' })
    applyServerEvent(state, { type: 'chat:message', message: message('m1', 'me', 'c1') })
    applyServerEvent(state, { type: 'chat:message', message: message('m1', 'me', 'c1') })
    expect(state.messages).toHaveLength(1)
    expect(state.pending).toEqual([])
  })

  it('takes the history from the server and keeps only undelivered messages pending', () => {
    const state = createRoomState()
    applyServerEvent(state, joined())
    state.pending.push({ clientMessageId: 'sent', text: 'a' }, { clientMessageId: 'lost', text: 'b' })
    applyServerEvent(state, joined([person('me')], [message('m1', 'me', 'sent')]))
    expect(state.messages.map(m => m.id)).toEqual(['m1'])
    expect(state.pending.map(p => p.clientMessageId)).toEqual(['lost'])
  })

  it('clears only the acknowledged pending item without restoring expired history', () => {
    const state = createRoomState()
    applyServerEvent(state, joined())
    state.pending.push({ clientMessageId: 'sent', text: 'a' }, { clientMessageId: 'other', text: 'b' })
    applyServerEvent(state, { type: 'chat:ack', clientMessageId: 'sent' })
    expect(state.pending.map(p => p.clientMessageId)).toEqual(['other'])
    expect(state.messages).toEqual([])
  })

  it('reports waiting, connected, disconnected and error', () => {
    const state = createRoomState()
    expect(roomStatus(state, 'connecting')).toBe('waiting')
    applyServerEvent(state, joined())
    expect(roomStatus(state, 'online')).toBe('waiting')
    applyServerEvent(state, { type: 'room:participant-joined', participant: person('peer', { role: 'guest' }) })
    expect(roomStatus(state, 'online')).toBe('connected')
    expect(roomStatus(state, 'reconnecting')).toBe('disconnected')
    expect(roomStatus(state, 'offline')).toBe('disconnected')
    applyServerEvent(state, { type: 'room:participant-left', participantId: 'peer' })
    expect(roomStatus(state, 'online')).toBe('disconnected')
    for (const phase of ['expired', 'unauthorized', 'replaced'] as Phase[])
      expect(roomStatus(state, phase)).toBe('error')
  })

  it('applies consent changes', () => {
    const state = createRoomState()
    applyServerEvent(state, joined())
    applyServerEvent(state, { type: 'room:consent-updated', participantId: 'me', consentToAi: true })
    expect(state.participants[0]?.consentToAi).toBe(true)
  })
})

class FakeSocket implements SocketLike {
  static all: FakeSocket[] = []
  sent: { type: string, consentVersion?: number }[] = []
  closed = false
  onopen: (() => void) | null = null
  onmessage: ((event: { data: unknown }) => void) | null = null
  onclose: ((event: { code: number }) => void) | null = null
  constructor() { FakeSocket.all.push(this) }
  send(data: string) { this.sent.push(JSON.parse(data)) }
  close() { this.closed = true }
  receive(event: ServerEvent) { this.onmessage?.({ data: JSON.stringify(event) }) }
}

const last = () => FakeSocket.all.at(-1)!

function setup() {
  const phases: Phase[] = []
  const events: ServerEvent[] = []
  const socket = createRoomSocket({
    url: 'ws://x/ws',
    auth: { roomId: 'r', token: 't' },
    createSocket: () => new FakeSocket(),
    onEvent: event => events.push(event),
    onPhase: phase => phases.push(phase),
  })
  socket.start()
  return { socket, phases, events }
}

describe('room socket', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    FakeSocket.all = []
  })
  afterEach(() => { vi.useRealTimers() })

  it('authenticates first and is online after room:joined', () => {
    const { socket, phases } = setup()
    expect(socket.send({ type: 'consent:update', consentToAi: true })).toBe(false)
    last().onopen?.()
    expect(last().sent).toEqual([{ type: 'auth', roomId: 'r', token: 't' }])
    last().receive(joined())
    expect(phases).toEqual(['connecting', 'online'])
    expect(socket.send({ type: 'consent:update', consentToAi: true })).toBe(true)
  })

  it('reconnects with backoff from 1 to 10 seconds, at most 10 times', () => {
    const { socket, phases } = setup()
    const delays = [1, 2, 4, 8, 10, 10, 10, 10, 10, 10]
    for (const seconds of delays) {
      const before = FakeSocket.all.length
      last().onclose?.({ code: 1006 })
      vi.advanceTimersByTime(seconds * 1000 - 1)
      expect(FakeSocket.all).toHaveLength(before)
      vi.advanceTimersByTime(1)
      expect(FakeSocket.all).toHaveLength(before + 1)
    }
    last().onclose?.({ code: 1006 })
    vi.advanceTimersByTime(60_000)
    expect(phases.at(-1)).toBe('offline')
    expect(FakeSocket.all).toHaveLength(11)
    socket.retry()
    expect(FakeSocket.all).toHaveLength(12)
  })

  it('starts the backoff over after a successful join', () => {
    setup()
    last().onclose?.({ code: 1006 })
    vi.advanceTimersByTime(1000)
    last().onopen?.()
    last().receive(joined())
    last().onclose?.({ code: 1006 })
    vi.advanceTimersByTime(1000)
    expect(FakeSocket.all).toHaveLength(3)
  })

  it.each([[4001, 'unauthorized'], [4004, 'expired'], [4009, 'replaced']])('does not reconnect after %i', (code, phase) => {
    const { phases } = setup()
    last().onclose?.({ code })
    vi.advanceTimersByTime(60_000)
    expect(FakeSocket.all).toHaveLength(1)
    expect(phases.at(-1)).toBe(phase)
  })

  it('drops a dead connection without waiting for the close event', () => {
    const { socket, phases } = setup()
    const first = last()
    first.onopen?.()
    first.receive(joined())
    socket.drop()
    expect(first.closed).toBe(true)
    expect(first.onmessage).toBeNull()
    expect(phases.at(-1)).toBe('reconnecting')
  })

  it('pings while connected and reconnects when the server stays silent', () => {
    const { events } = setup()
    const first = last()
    first.onopen?.()
    first.receive(joined())
    vi.advanceTimersByTime(LIMITS.pingMs)
    expect(first.sent.at(-1)).toEqual({ type: 'ping' })
    first.receive({ type: 'pong' })
    expect(events.map(e => e.type)).toEqual(['room:joined'])
    vi.advanceTimersByTime(LIMITS.idleMs + LIMITS.pingMs)
    expect(first.closed).toBe(true)
  })

  it('skips the wait on resume without granting new attempts', () => {
    const { socket, phases } = setup()
    socket.resume() // nothing is waiting
    expect(FakeSocket.all).toHaveLength(1)
    for (let i = 0; i < LIMITS.reconnectAttempts; i++) {
      last().onclose?.({ code: 1006 })
      socket.resume()
      expect(FakeSocket.all).toHaveLength(i + 2)
    }
    last().onclose?.({ code: 1006 })
    expect(phases.at(-1)).toBe('offline')
    socket.resume()
    vi.advanceTimersByTime(60_000)
    expect(FakeSocket.all).toHaveLength(11)
  })

  it('stops for good', () => {
    const { socket } = setup()
    socket.stop()
    vi.advanceTimersByTime(60_000)
    expect(FakeSocket.all).toHaveLength(1)
  })
})

describe('room controller', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    FakeSocket.all = []
  })
  afterEach(() => { vi.useRealTimers() })

  function controller() {
    const state = createRoomState()
    const network = new EventTarget()
    const phases: Phase[] = []
    const room = createRoomController({
      url: 'ws://x/ws',
      auth: { roomId: 'r', token: 't' },
      state: () => state,
      apply: event => applyServerEvent(state, event),
      onPhase: phase => phases.push(phase),
      network,
      createSocket: () => new FakeSocket(),
    })
    room.start()
    const join = () => {
      last().onopen?.()
      last().receive(joined())
    }
    const sends = () => FakeSocket.all.flatMap(s => s.sent).filter(e => e.type === 'chat:send')
    return { state, network, phases, room, join, sends }
  }

  it('sends an unconfirmed message again after a reconnect and shows it once', () => {
    const { state, network, room, join, sends } = controller()
    join()
    network.dispatchEvent(new Event('offline'))
    room.send('hi')
    expect(sends()).toHaveLength(0)
    network.dispatchEvent(new Event('online'))
    join()
    expect(sends()).toHaveLength(1)
    const { clientMessageId } = state.pending[0]!
    last().receive({ type: 'chat:message', message: message('m1', 'me', clientMessageId) })
    expect(state.pending).toEqual([])
    expect(state.messages).toHaveLength(1)
  })

  it('keeps the voice marker on the first send and on a resend, and omits it for typed text', () => {
    const { state, network, room, join, sends } = controller()
    join()
    room.send('набрано')
    room.send('сказано голосом', true)
    expect(sends().map(e => (e as { voice?: boolean }).voice)).toEqual([undefined, true])
    expect(state.pending.map(p => p.voice)).toEqual([undefined, true])
    network.dispatchEvent(new Event('offline'))
    network.dispatchEvent(new Event('online'))
    join()
    expect(sends().slice(-2).map(e => (e as { voice?: boolean }).voice)).toEqual([undefined, true])
  })

  it('sends again after the server rate limits', () => {
    const { state, room, join, sends } = controller()
    join()
    room.send('hi')
    last().receive({ type: 'error', code: 'RATE_LIMITED', message: 'slow down' })
    vi.advanceTimersByTime(LIMITS.eventWindowMs)
    expect(sends()).toHaveLength(2)
    last().receive({ type: 'chat:message', message: message('m1', 'me', state.pending[0]!.clientMessageId) })
    expect(state.notice).toBeNull()
  })

  it('never upgrades outbox permissions when consent is later granted or restored', () => {
    const { network, room, join, sends } = controller()
    join()
    room.send('off')
    const change = (consentToAi: boolean, consentVersion: number) =>
      last().receive({ type: 'room:consent-updated', participantId: 'me', consentToAi, consentVersion })
    change(true, 0)
    room.send('on')
    change(false, 1)
    change(true, 1)
    last().receive({ type: 'error', code: 'RATE_LIMITED', message: 'slow down' })
    vi.advanceTimersByTime(LIMITS.eventWindowMs)
    expect(sends().map(e => e.consentVersion)).toEqual([undefined, 0, undefined, undefined])
    network.dispatchEvent(new Event('offline'))
    network.dispatchEvent(new Event('online'))
    join()
    expect(sends().slice(-2).every(e => e.consentVersion === undefined)).toBe(true)
  })

  it('ignores network events after stop', () => {
    const { network, phases, room, join } = controller()
    join()
    room.stop()
    const seen = phases.length
    network.dispatchEvent(new Event('offline'))
    network.dispatchEvent(new Event('online'))
    vi.advanceTimersByTime(60_000)
    expect(phases).toHaveLength(seen)
    expect(FakeSocket.all).toHaveLength(1)
  })
})
