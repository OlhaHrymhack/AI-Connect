// REST behaviour of rooms, independent of the HTTP framework.
import { LIMITS } from '../../shared/contracts/limits'
import { CreateRoomSchema, ROOM_ID, type ApiError, type ApiErrorCode, type RoomAccess } from '../../shared/contracts/rest'
import { isAllowedOrigin } from '../utils/origin'
import { createRateLimiter } from './rateLimit'
import type { Participant, Room, RoomStore } from './rooms'

export interface RoomRequest {
  origin: string | null | undefined
  ip: string
  /** Raw JSON; null when it could not be read within the size limit. */
  body: string | null
}
export interface RoomResponse {
  status: number
  body: RoomAccess | ApiError
}

const fail = (status: number, code: ApiErrorCode, message: string): RoomResponse => ({ status, body: { code, message } })
const access = (status: number, room: Room, participant: Participant): RoomResponse => ({
  status,
  body: { roomId: room.id, participantId: participant.id, token: participant.token, expiresAt: room.expiresAt },
})

function parseEntry(body: string | null) {
  if (body === null || Buffer.byteLength(body) > LIMITS.maxBodyBytes) return null
  try {
    return CreateRoomSchema.safeParse(JSON.parse(body)).data ?? null
  }
  catch {
    return null
  }
}

export function createRoomApi(deps: { store: RoomStore, allowedOrigin: () => string, now?: () => number }) {
  const creates = createRateLimiter(LIMITS.createPerIp, LIMITS.createWindowMs, deps.now)
  const joins = createRateLimiter(LIMITS.joinPerIp, LIMITS.joinWindowMs, deps.now)
  const wrongOrigin = (request: RoomRequest) => !isAllowedOrigin(request.origin, deps.allowedOrigin())
  const forbidden = () => fail(403, 'FORBIDDEN_ORIGIN', 'This origin is not allowed.')
  const invalid = () => fail(400, 'INVALID', 'Check the name (1-40 characters) and the language.')
  const limited = () => fail(429, 'RATE_LIMITED', 'Too many requests. Try again later.')

  return {
    sweep() {
      deps.store.sweep()
      creates.sweep()
      joins.sweep()
    },

    create(request: RoomRequest): RoomResponse {
      if (wrongOrigin(request)) return forbidden()
      const entry = parseEntry(request.body)
      if (!entry) return invalid()
      if (!creates.take(request.ip)) return limited()
      const { demo, ...host } = entry
      const made = deps.store.create(host, demo)
      return made ? access(201, made.room, made.participant) : limited()
    },

    join(roomId: string, request: RoomRequest): RoomResponse {
      if (wrongOrigin(request)) return forbidden()
      if (!joins.take(request.ip)) return limited()
      const entry = parseEntry(request.body)
      if (!entry) return invalid()
      const joined = ROOM_ID.test(roomId) ? deps.store.join(roomId, { name: entry.name, language: entry.language, consentToAi: entry.consentToAi }) : 'not_found'
      if (joined === 'not_found') return fail(404, 'ROOM_NOT_FOUND', 'The room does not exist or has expired.')
      if (joined === 'full') return fail(403, 'ROOM_FULL', 'The room already has two participants.')
      return access(200, joined.room, joined.participant)
    },
  }
}
