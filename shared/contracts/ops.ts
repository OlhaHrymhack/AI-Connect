import { z } from 'zod'

/** What /api/ops/stream sends. Counters and short hashes only: no text, names, tokens or room ids. */
const count = z.number().int().nonnegative()
const BreakerSchema = z.enum(['closed', 'open', 'half-open'])

export const OpsSnapshotSchema = z.object({
  at: z.number(),
  health: z.object({
    uptimeSec: z.number().nonnegative(),
    rooms: count,
    sockets: count,
    heapMb: z.number().nonnegative(),
    eventLoopLagMs: z.number().nonnegative(),
    aiGlobal: z.object({ hourUsed: count, hourLimit: z.number().nonnegative(), dayUsed: count, dayLimit: z.number().nonnegative() }),
  }),
  ai: z.object({
    breaker: BreakerSchema,
    summary: z.object({
      windowMs: z.number(),
      requests: count,
      errors: count,
      rejected: count,
      p50Ms: z.number().nullable(),
      p95Ms: z.number().nullable(),
    }),
    events: z.array(z.object({
      ts: z.number(),
      traceId: z.string(),
      op: z.enum(['translate', 'assistant']),
      roomHash: z.string(),
      outcome: z.enum(['ok', 'error', 'cancelled', 'rejected']),
      latencyMs: z.number(),
      inputTokens: count,
      outputTokens: count,
      reason: z.enum(['breaker', 'rate_limited']).optional(),
    })).max(500),
  }),
  samples: z.array(z.object({
    ts: z.number(), rooms: count, sockets: count, heapMb: z.number(), rssMb: z.number(), lagMs: z.number(),
  })).max(500),
  rooms: z.array(z.object({
    roomHash: z.string(), messages: count, maxMessages: count, participants: count, ttlSec: count,
  })).max(1000),
})
export type OpsSnapshot = z.infer<typeof OpsSnapshotSchema>
