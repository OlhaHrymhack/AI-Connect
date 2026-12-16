// Room events over an abstract connection; the WebSocket route is only transport.
import { randomUUID } from 'node:crypto'
import { LIMITS } from '../../shared/contracts/limits'
import { CLOSE, ClientEventSchema, type ChatMessage, type ClientEvent, type PublicParticipant, type ServerEvent } from '../../shared/contracts/ws'
import { createRateLimiter } from './rateLimit'
import type { Participant, Room, RoomStore } from './rooms'

export interface Connection {
  id: string
  send(data: string): void
  close(code: number, reason: string): void
}

interface Session {
  connection: Connection
  authTimer: ReturnType<typeof setTimeout>
  member?: { roomId: string, participantId: string }
  throttled?: boolean
  lastSeen: number
}

export function createRealtime({ store }: { store: RoomStore }) {
  const sessions = new Map<string, Session>()
  // Keep only IDs beyond the visible history. A peer cannot evict the sender's receipts.
  const receipts = new WeakMap<Participant, Set<string>>()
  const events = createRateLimiter(LIMITS.eventsPerWindow, LIMITS.eventWindowMs)

  const emit = (session: Session, event: ServerEvent) => session.connection.send(JSON.stringify(event))
  const fail = (session: Session, code: 'INVALID' | 'RATE_LIMITED', message: string) =>
    emit(session, { type: 'error', code, message })

  const inRoom = (roomId: string) => [...sessions.values()].filter(s => s.member?.roomId === roomId)
  const broadcast = (roomId: string, event: ServerEvent, except?: Session) => {
    for (const session of inRoom(roomId)) if (session !== except) emit(session, event)
  }

  const view = (room: Room, participant: Participant): PublicParticipant => ({
    id: participant.id,
    name: participant.name,
    language: participant.language,
    role: participant.role,
    consentToAi: participant.consentToAi,
    online: inRoom(room.id).some(s => s.member?.participantId === participant.id),
  })

  /** Forgets the connection and tells the room that the participant went offline. */
  function drop(id: string) {
    const session = sessions.get(id)
    if (!session) return
    clearTimeout(session.authTimer)
    sessions.delete(id)
    if (session.member)
      broadcast(session.member.roomId, { type: 'room:participant-left', participantId: session.member.participantId })
  }

  function end(session: Session, code: number, reason: string) {
    drop(session.connection.id)
    session.connection.close(code, reason)
  }

  function expire(session: Session) {
    // No participant-left: the whole room is gone.
    session.member = undefined
    end(session, CLOSE.expired, 'room expired')
  }

  function authenticate(session: Session, event: Extract<ClientEvent, { type: 'auth' }>) {
    const found = store.authenticate(event.roomId, event.token)
    if (!found) return end(session, CLOSE.auth, 'unauthorized')
    const { room, participant } = found
    // Counted per participant, so reconnecting does not reset the budget.
    if (!events.take(participant.id)) return end(session, CLOSE.tryLater, 'too many events')

    const older = inRoom(room.id).find(s => s.member?.participantId === participant.id)
    if (older) end(older, CLOSE.replaced, 'replaced')

    clearTimeout(session.authTimer)
    session.member = { roomId: room.id, participantId: participant.id }
    emit(session, {
      type: 'room:joined',
      self: view(room, participant),
      participants: room.participants.map(p => view(room, p)),
      messages: room.messages,
      expiresAt: room.expiresAt,
    })
    broadcast(room.id, { type: 'room:participant-joined', participant: view(room, participant) }, session)
  }

  function chat(session: Session, room: Room, sender: Participant, event: Extract<ClientEvent, { type: 'chat:send' }>) {
    const repeated = room.messages.find(m => m.senderId === sender.id && m.clientMessageId === event.clientMessageId)
    if (repeated) return emit(session, { type: 'chat:message', message: repeated })

    const ids = receipts.get(sender) ?? new Set<string>()
    if (ids.has(event.clientMessageId))
      return emit(session, { type: 'chat:ack', clientMessageId: event.clientMessageId })
    ids.add(event.clientMessageId)
    if (ids.size > LIMITS.maxReceiptsPerSender) ids.delete(ids.values().next().value!)
    receipts.set(sender, ids)

    const message: ChatMessage = {
      id: randomUUID(),
      clientMessageId: event.clientMessageId,
      senderId: sender.id,
      text: event.text,
      lang: sender.language,
      aiAllowed: sender.consentToAi,
      sentAt: Date.now(),
    }
    room.messages.push(message)
    if (room.messages.length > LIMITS.maxMessages) room.messages.shift()
    broadcast(room.id, { type: 'chat:message', message })
  }

  function handle(session: Session, event: ClientEvent) {
    if (!session.member) return event.type === 'auth' ? authenticate(session, event) : end(session, CLOSE.auth, 'auth required')

    const room = store.get(session.member.roomId)
    const sender = room?.participants.find(p => p.id === session.member?.participantId)
    if (!room || !sender) return expire(session)

    switch (event.type) {
      case 'auth':
        return fail(session, 'INVALID', 'Already authenticated.')
      case 'ping':
        return emit(session, { type: 'pong' })
      case 'chat:send':
        return chat(session, room, sender, event)
      case 'consent:update':
        sender.consentToAi = event.consentToAi
        return broadcast(room.id, { type: 'room:consent-updated', participantId: sender.id, consentToAi: event.consentToAi })
    }
  }

  function parse(raw: string): ClientEvent | null {
    if (Buffer.byteLength(raw) > LIMITS.maxFrameBytes) return null
    try {
      return ClientEventSchema.safeParse(JSON.parse(raw)).data ?? null
    }
    catch {
      return null
    }
  }

  return {
    open(connection: Connection) {
      if ([...sessions.values()].filter(s => !s.member).length >= LIMITS.maxPendingSockets)
        return connection.close(CLOSE.tryLater, 'busy')
      const session: Session = {
        connection,
        lastSeen: Date.now(),
        authTimer: setTimeout(() => end(session, CLOSE.auth, 'auth timeout'), LIMITS.authTimeoutMs),
      }
      sessions.set(connection.id, session)
    },

    message(id: string, raw: string) {
      const session = sessions.get(id)
      if (!session) return
      if (!events.take(session.member?.participantId ?? id)) {
        // One reply per burst: answering every frame would grow the send buffer of a peer that never reads.
        if (!session.throttled) fail(session, 'RATE_LIMITED', 'Too many events. Slow down.')
        session.throttled = true
        return
      }
      session.throttled = false
      session.lastSeen = Date.now()
      const event = parse(raw)
      if (event) return handle(session, event)
      return session.member ? fail(session, 'INVALID', 'The event is not valid.') : end(session, CLOSE.auth, 'auth required')
    },

    closed: drop,

    sweep() {
      for (const session of [...sessions.values()]) {
        if (!session.member) continue
        if (!store.get(session.member.roomId)) expire(session)
        // A half-open connection would otherwise keep the participant online.
        else if (Date.now() - session.lastSeen > LIMITS.idleMs) end(session, CLOSE.tryLater, 'idle')
      }
      store.sweep()
      events.sweep()
    },
  }
}
