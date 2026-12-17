// In-memory rooms. Identity is decided here, never by the client.
import { randomBytes, randomUUID } from 'node:crypto'
import { LIMITS } from '../../shared/contracts/limits'
import type { Entry } from '../../shared/contracts/rest'
import type { ChatMessage } from '../../shared/contracts/ws'

export interface Participant extends Entry {
  consentVersion: number
  assistant?: AbortController
  id: string
  token: string
  role: 'host' | 'guest'
}

export interface Room {
  id: string
  expiresAt: number
  participants: Participant[]
  messages: ChatMessage[]
  lifetime: AbortController
  mockId?: string
}

const ALPHABET = 'abcdefghijklmnopqrstuvwxyz234567'
const newRoomId = () => Array.from(randomBytes(12), (byte) => ALPHABET[byte & 31]).join('')
const newParticipant = (entry: Entry, role: Participant['role']): Participant =>
  ({ ...entry, role, consentVersion: 0, id: randomUUID(), token: randomBytes(32).toString('base64url') })

export function createRoomStore(now: () => number = Date.now) {
  const rooms = new Map<string, Room>()

  const get = (id: string): Room | undefined => {
    const room = rooms.get(id)
    if (!room || now() < room.expiresAt) return room
    room.lifetime.abort()
    rooms.delete(id)
    return undefined
  }

  const sweep = () => {
    for (const id of rooms.keys()) get(id)
  }

  return {
    get,
    sweep,
    size: () => rooms.size,
    /** Counters per live room for the ops view; no names, tokens or text. */
    list: () => [...rooms.values()].map(r => ({ id: r.id, messages: r.messages.length, participants: r.participants.length, expiresAt: r.expiresAt })),

    /** Returns null when the live-room limit is reached. */
    create(entry: Entry, demo = false) {
      sweep()
      if (rooms.size >= LIMITS.maxLiveRooms) return null
      const participant = newParticipant(entry, 'host')
      const room: Room = { id: newRoomId(), expiresAt: now() + LIMITS.roomTtlMs, participants: [participant], messages: [], lifetime: new AbortController() }
      if (demo) {
        const language = entry.language === 'uk' ? 'en' : 'uk'
        const peer = newParticipant({ name: 'Alex · MOCK', language, consentToAi: true }, 'guest')
        room.mockId = peer.id
        room.participants.push(peer)
        const examples = language === 'en'
          ? ['Hi! I’m planning a weekend in Kyiv.', 'What’s your favorite place for coffee?']
          : ['Привіт! Планую вихідні у Києві.', 'Де тобі найбільше подобається пити каву?']
        room.messages = examples.map(text => ({
          id: randomUUID(), clientMessageId: randomUUID(), senderId: peer.id, text,
          lang: language, sentAt: now(), aiAllowed: true, translation: { status: 'skipped', reason: 'demo' },
        }))
      }
      rooms.set(room.id, room)
      return { room, participant }
    },

    join(id: string, entry: Entry) {
      const room = get(id)
      if (!room) return 'not_found' as const
      if (room.participants.length >= LIMITS.maxParticipants) return 'full' as const
      const participant = newParticipant(entry, 'guest')
      room.participants.push(participant)
      return { room, participant }
    },

    authenticate(id: string, token: string) {
      const room = get(id)
      const participant = token ? room?.participants.find(p => p.id !== room.mockId && p.token === token) : undefined
      return room && participant ? { room, participant } : null
    },
  }
}

export type RoomStore = ReturnType<typeof createRoomStore>
