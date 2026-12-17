// WebSocket events, shared by the server and the client.
import { z } from 'zod'
import { LIMITS } from './limits'
import { LanguageSchema } from './rest'

export const CLOSE = { auth: 4001, expired: 4004, replaced: 4009, tryLater: 1013 } as const

const iceServer = z.object({
  urls: z.array(z.string()),
  username: z.string().optional(),
  credential: z.string().optional(),
})
export type IceServer = z.infer<typeof iceServer>

const signals = [
  z.object({ type: z.literal('rtc:offer'), sdp: z.string().min(1) }),
  z.object({ type: z.literal('rtc:answer'), sdp: z.string().min(1) }),
  z.object({
    type: z.literal('rtc:ice-candidate'),
    candidate: z.object({
      candidate: z.string().max(4096),
      sdpMid: z.string().nullish(),
      sdpMLineIndex: z.number().int().nonnegative().nullish(),
      usernameFragment: z.string().nullish(),
    }),
  }),
] as const
export type Signal = z.infer<typeof signals[number]>

export const ClientEventSchema = z.discriminatedUnion('type', [
  ...signals,
  z.object({ type: z.literal('auth'), roomId: z.string().max(64), token: z.string().max(128) }),
  z.object({
    type: z.literal('chat:send'),
    consentVersion: z.number().int().nonnegative().optional(),
    clientMessageId: z.string().min(1).max(64),
    text: z.string().max(LIMITS.messageLength).refine(text => text.trim().length > 0),
    /** The text was recognised from speech in the sender's browser. */
    voice: z.boolean().optional(),
  }),
  z.object({ type: z.literal('consent:update'), consentToAi: z.boolean() }),
  z.object({ type: z.literal('ping') }),
])
export type ClientEvent = z.infer<typeof ClientEventSchema>

export const PublicParticipantSchema = z.object({
  id: z.string(),
  name: z.string(),
  language: LanguageSchema,
  role: z.enum(['host', 'guest']),
  consentVersion: z.number().int().nonnegative().optional(),
  consentToAi: z.boolean(),
  online: z.boolean(),
})
export type PublicParticipant = z.infer<typeof PublicParticipantSchema>

const translationFields = {
  status: z.enum(['pending', 'skipped', 'failed', 'completed']),
  text: z.string().optional(),
  reason: z.enum(['demo', 'same_language', 'no_consent', 'no_recipient', 'rate_limited', 'truncated', 'timeout', 'upstream', 'unavailable']).optional(),
}
const TranslationSchema = z.object(translationFields)
export type Translation = z.infer<typeof TranslationSchema>

export const ChatMessageSchema = z.object({
  id: z.string(),
  clientMessageId: z.string(),
  senderId: z.string(),
  text: z.string(),
  lang: LanguageSchema,
  /** The sender's consent at the moment of sending. */
  aiAllowed: z.boolean(),
  sentAt: z.number(),
  translation: TranslationSchema,
  /** Set only for text that was recognised from speech. */
  voice: z.boolean().optional(),
})
export type ChatMessage = z.infer<typeof ChatMessageSchema>

const MetricsSchema = z.object({
  requests: z.number(), errors: z.number(), cancelled: z.number(), missing: z.number(),
  latencyMs: z.number().nullable(), ttftMs: z.number().nullable(),
  inputTokens: z.number(), outputTokens: z.number(), costUsd: z.number().nullable(),
})
export type Metrics = z.infer<typeof MetricsSchema>

export const ServerEventSchema = z.discriminatedUnion('type', [
  ...signals,
  z.object({
    type: z.literal('room:joined'),
    metrics: MetricsSchema.optional(),
    self: PublicParticipantSchema,
    iceServers: z.array(iceServer),
    participants: z.array(PublicParticipantSchema),
    messages: z.array(ChatMessageSchema),
    expiresAt: z.number(),
  }),
  z.object({ type: z.literal('room:metrics'), metrics: MetricsSchema }),
  z.object({ type: z.literal('room:participant-joined'), participant: PublicParticipantSchema }),
  z.object({ type: z.literal('room:participant-left'), participantId: z.string() }),
  z.object({ type: z.literal('room:consent-updated'), participantId: z.string(), consentToAi: z.boolean(), consentVersion: z.number().int().nonnegative().optional() }),
  z.object({ type: z.literal('chat:message'), message: ChatMessageSchema }),
  z.object({ type: z.literal('chat:translation'), messageId: z.string(), ...translationFields }),
  z.object({ type: z.literal('chat:ack'), clientMessageId: z.string() }),
  z.object({ type: z.literal('pong') }),
  z.object({ type: z.literal('error'), code: z.enum(['INVALID', 'RATE_LIMITED']), message: z.string() }),
])
export type ServerEvent = z.infer<typeof ServerEventSchema>
