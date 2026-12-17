import { recordAi } from '../services/ai/metrics'
import { createAi } from '../services/ai/openai'
import { createTranslator } from '../services/ai/translate'
import { createIceServers } from '../services/ice'
// The single process-wide room state.
import { createRealtime } from '../services/realtime'
import { createRoomApi } from '../services/roomApi'
import { createRoomStore } from '../services/rooms'
import { LIMITS } from '../../shared/contracts/limits'
import { buildSnapshot } from '../services/ops/snapshot'
import { createLagMonitor, createTelemetry } from '../services/ops/telemetry'
import type { RuntimeStats } from './health'

export const roomStore = createRoomStore()
export const roomApi = createRoomApi({ store: roomStore, allowedOrigin: () => useRuntimeConfig().allowedOrigin })

// Bounded in-memory telemetry for /ops (ADR-018): reset by every restart or deploy.
export const telemetry = createTelemetry()
const lag = createLagMonitor()
let lastLagMs = 0

let sharedAi: ReturnType<typeof createAi> | undefined
export function roomAi() {
  return sharedAi ??= createAi(useRuntimeConfig(), (id, measurement, rates) => {
    const room = roomStore.get(id)
    if (!room) return
    recordAi(room, measurement, rates)
    realtime.publishMetrics(room)
  }, { telemetry })
}

let translator: ReturnType<typeof createTranslator> | undefined
export const realtime = createRealtime({
  store: roomStore,
  iceServers: () => createIceServers(useRuntimeConfig()),
  translate: (request) => {
    translator ??= createTranslator(roomAi())
    return translator(request)
  },
})

// Sockets first: they must learn about expiry before the room is deleted.
setInterval(() => {
  realtime.sweep()
  roomApi.sweep()
  lastLagMs = lag.read()
  const { heapUsed, rss } = process.memoryUsage()
  telemetry.sample({ rooms: roomStore.size(), sockets: realtime.sockets(), heapMb: heapUsed / 1048576, rssMb: rss / 1048576, lagMs: lastLagMs })
}, 10_000).unref()

/** Counters for /api/health and /ops. Nothing here identifies a room or a person. */
export function runtimeStats(): RuntimeStats {
  return {
    uptimeSec: process.uptime(),
    rooms: roomStore.size(),
    sockets: realtime.sockets(),
    heapMb: process.memoryUsage().heapUsed / 1048576,
    eventLoopLagMs: lastLagMs,
    aiGlobal: roomAi().budget.usage(),
  }
}

/** The ops view of the process: assembled on demand, never stored. */
export function opsSnapshot() {
  return buildSnapshot({
    telemetry, stats: runtimeStats(), breaker: roomAi().breaker.state(), rooms: roomStore.list(), maxMessages: LIMITS.maxMessages,
  })
}
