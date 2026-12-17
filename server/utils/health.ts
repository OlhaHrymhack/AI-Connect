export interface RuntimeStats {
  uptimeSec: number
  rooms: number
  sockets: number
  heapMb: number
  eventLoopLagMs: number
  aiGlobal: { hourUsed: number, hourLimit: number, dayUsed: number, dayLimit: number }
}

const round1 = (n: number) => Math.round(n * 10) / 10

/** Public health data: counters only. No room ids, names, tokens or message text. */
export function healthPayload(env: Record<string, string | undefined>, stats?: RuntimeStats) {
  const base = { status: 'ok' as const, commit: env.RENDER_GIT_COMMIT || env.GIT_COMMIT || 'unknown' }
  if (!stats) return base
  return {
    ...base,
    uptimeSec: Math.floor(stats.uptimeSec),
    rooms: stats.rooms,
    sockets: stats.sockets,
    heapMb: round1(stats.heapMb),
    eventLoopLagMs: round1(stats.eventLoopLagMs),
    aiGlobal: stats.aiGlobal,
  }
}
