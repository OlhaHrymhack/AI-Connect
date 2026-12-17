import type { BreakerState } from './breaker'
import type { Telemetry } from './telemetry'
import type { RuntimeStats } from '../../utils/health'

interface Inputs {
  telemetry: Telemetry
  stats: RuntimeStats
  breaker: BreakerState
  rooms: Array<{ id: string, messages: number, participants: number, expiresAt: number }>
  now?: number
  maxMessages: number
}

/** Everything /ops shows. Counters and short hashes only: no text, names, tokens or room ids. */
export function buildSnapshot({ telemetry, stats, breaker, rooms, maxMessages, now = Date.now() }: Inputs) {
  return {
    at: now,
    health: stats,
    ai: {
      breaker,
      summary: telemetry.summary(60_000),
      events: telemetry.events().slice(-100),
    },
    samples: telemetry.samples(),
    rooms: rooms.map(r => ({
      roomHash: telemetry.hash(r.id),
      messages: r.messages,
      maxMessages,
      participants: r.participants,
      ttlSec: Math.max(0, Math.round((r.expiresAt - now) / 1000)),
    })),
  }
}
