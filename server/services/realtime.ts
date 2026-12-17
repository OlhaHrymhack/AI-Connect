// Room events over an abstract connection; the WebSocket route is only transport.
import { randomUUID } from 'node:crypto'
import { LIMITS } from '../../shared/contracts/limits'
import { CLOSE, ClientEventSchema, type ChatMessage, type ClientEvent, type IceServer, type PublicParticipant, type ServerEvent } from '../../shared/contracts/ws'
import { metricsSnapshot } from './ai/metrics'
import { createMessageTranslations } from './ai/messages'
import type { Translate } from './ai/translate'
import { stun } from './ice'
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
  joining?: string
  throttled?: boolean
  lastSeen: number
}

export function createRealtime({ store, iceServers, translate }: { store: RoomStore, translate?: Translate, iceServers?: () => Promise<IceServer[]> }) {
  const sessions = new Map<string, Session>()
  // A one-hour credential outlives this room. Share in-flight work across reconnects.
  const credentials = new WeakMap<Participant, { request: Promise<IceServer[]>, until: number }>()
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

  const translations = createMessageTranslations(store,
    (id, participantId) => store.get(id)?.mockId === participantId || inRoom(id).some(s => s.member?.participantId === participantId),
    broadcast, translate)

  const view = (room: Room, participant: Participant): PublicParticipant => ({
    id: participant.id,
    name: participant.name,
    language: participant.language,
    role: participant.role,
    consentToAi: participant.consentToAi,
    consentVersion: participant.consentVersion,
    online: room.mockId === participant.id || inRoom(room.id).some(s => s.member?.participantId === participant.id),
  })

  /** Forgets the connection and tells the room that the participant went offline. */
  function drop(id: string) {
    const session = sessions.get(id)
    if (!session) return
    clearTimeout(session.authTimer)
    sessions.delete(id)
    if (session.member) {
      const member = session.member
      store.get(member.roomId)?.participants.find(p => p.id === member.participantId)?.assistant?.abort()
      broadcast(session.member.roomId, { type: 'room:participant-left', participantId: session.member.participantId })
      if (!inRoom(session.member.roomId).length) translations.disconnected(session.member.roomId)
    }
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

    const older = [...sessions.values()].find(s => s.member?.participantId === participant.id || s.joining === participant.id)
    if (older) end(older, CLOSE.replaced, 'replaced')

    clearTimeout(session.authTimer)
    session.joining = participant.id
    if (room.mockId) return join(session, room, participant, [])
    if (!iceServers) return join(session, room, participant, stun)
    let cached = credentials.get(participant)
    if (!cached || cached.until <= Date.now()) {
      const entry = { request: iceServers().catch(() => stun), until: room.expiresAt }
      credentials.set(participant, entry)
      void entry.request.then((servers) => {
        if (!servers.some(s => s.credential)) entry.until = Date.now() + 30_000
      })
      cached = entry
    }
    void cached.request.then(servers => join(session, room, participant, servers))
  }

  function join(session: Session, room: Room, participant: Participant, servers: IceServer[]) {
    if (sessions.get(session.connection.id) !== session) return
    if (!store.get(room.id)) return expire(session)
    session.joining = undefined
    session.member = { roomId: room.id, participantId: participant.id }
    emit(session, {
      type: 'room:joined',
      metrics: metricsSnapshot(room),
      iceServers: servers,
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

    // A delayed frame must still refer to the same uninterrupted grant of consent.
    const aiAllowed = sender.consentToAi && event.consentVersion === sender.consentVersion
    const message: ChatMessage = {
      id: randomUUID(),
      clientMessageId: event.clientMessageId,
      senderId: sender.id,
      text: event.text,
      lang: sender.language,
      aiAllowed,
      sentAt: Date.now(),
      translation: aiAllowed ? translations.plan(room, sender) : { status: 'skipped', reason: 'no_consent' },
      ...(event.voice ? { voice: true } : {}),
    }
    room.messages.push(message)
    if (room.messages.length > LIMITS.maxMessages) room.messages.shift()
    broadcast(room.id, { type: 'chat:message', message })
    void translations.run(room, message, sender)
  }

  function handle(session: Session, event: ClientEvent) {
    if (session.joining) return end(session, CLOSE.auth, 'join in progress')
    if (!session.member) return event.type === 'auth' ? authenticate(session, event) : end(session, CLOSE.auth, 'auth required')

    const room = store.get(session.member.roomId)
    const sender = room?.participants.find(p => p.id === session.member?.participantId)
    if (!room || !sender) return expire(session)

    switch (event.type) {
      case 'auth':
        return fail(session, 'INVALID', 'Already authenticated.')
      case 'rtc:offer':
      case 'rtc:answer':
      case 'rtc:ice-candidate':
        if ((event.type === 'rtc:offer' && sender.role !== 'host')
          || (event.type === 'rtc:answer' && sender.role !== 'guest'))
          return fail(session, 'INVALID', 'Invalid signaling role.')
        return broadcast(room.id, event, session)
      case 'ping':
        return emit(session, { type: 'pong' })
      case 'chat:send':
        return chat(session, room, sender, event)
      case 'consent:update':
        sender.consentToAi = event.consentToAi
        if (!sender.consentToAi) {
          sender.assistant?.abort()
          sender.consentVersion++
          for (const message of room.messages) {
            if (message.senderId === sender.id) message.aiAllowed = false
          }
        }
        return broadcast(room.id, { type: 'room:consent-updated', participantId: sender.id, consentToAi: event.consentToAi, consentVersion: sender.consentVersion })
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
    publishMetrics(room: Room) {
      broadcast(room.id, { type: 'room:metrics', metrics: metricsSnapshot(room) })
    },
    retryTranslation: translations.retry,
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

    sockets: () => sessions.size,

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
