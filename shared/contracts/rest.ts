import { z } from 'zod'
import { LIMITS } from './limits'

export const LanguageSchema = z.enum(['uk', 'en'])
export type Language = z.infer<typeof LanguageSchema>

/** 12 base32 characters, 60 bits. */
export const ROOM_ID = /^[a-z2-7]{12}$/

export const EntrySchema = z.object({
  name: z.string().trim().min(1).max(LIMITS.nameLength),
  language: LanguageSchema,
  consentToAi: z.boolean().default(false),
})
export const CreateRoomSchema = EntrySchema.extend({ demo: z.boolean().optional() })
export type Entry = z.infer<typeof EntrySchema>

export interface RoomAccess {
  roomId: string
  participantId: string
  token: string
  expiresAt: number
}

export type ApiErrorCode = 'INVALID' | 'FORBIDDEN_ORIGIN' | 'ROOM_NOT_FOUND' | 'ROOM_FULL' | 'RATE_LIMITED'
export interface ApiError {
  code: ApiErrorCode
  message: string
}
