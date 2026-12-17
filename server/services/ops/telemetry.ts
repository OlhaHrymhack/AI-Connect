// In-memory telemetry: fixed-size ring buffers, no disk, no message text.
import { createHash, randomBytes } from 'node:crypto'
import { monitorEventLoopDelay } from 'node:perf_hooks'

export type AiOp = 'translate' | 'assistant'
export type AiOutcome = 'ok' | 'error' | 'cancelled' | 'rejected'

export interface AiEventInput {
  op: AiOp
  roomId: string
  outcome: AiOutcome
  latencyMs: number
  usage?: { input: number, output: number }
  reason?: 'breaker' | 'rate_limited'
}

/** Only these fields ever leave the process: whatever else a caller passes is dropped. */
export interface AiEvent {
  ts: number
  traceId: string
  op: AiOp
  roomHash: string
  outcome: AiOutcome
  latencyMs: number
  inputTokens: number
  outputTokens: number
  reason?: 'breaker' | 'rate_limited'
}

export interface StateSample { ts: number, rooms: number, sockets: number, heapMb: number, rssMb: number, lagMs: number }

interface Options {
  now?: () => number
  capacity?: number
  samples?: number
  salt?: string
  log?: (line: string) => void
}

function ring<T>(size: number) {
  const items: T[] = []
  let next = 0
  return {
    push(item: T) {
      items[next] = item
      next = (next + 1) % size
    },
    // Oldest first.
    all: (): T[] => (items.length < size ? items.slice() : [...items.slice(next), ...items.slice(0, next)]),
  }
}

const percentile = (sorted: number[], p: number) => sorted.length ? sorted[Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1)]! : null

export function createTelemetry({ now = Date.now, capacity = 500, samples = 360, salt = randomBytes(8).toString('hex'), log = line => console.info(line) }: Options = {}) {
  const events = ring<AiEvent>(capacity)
  const states = ring<StateSample>(samples)
  // Room ids are bearer-like secrets in links: only a salted short hash is ever shown.
  const hash = (roomId: string) => createHash('sha256').update(salt + roomId).digest('hex').slice(0, 12)

  return {
    hash,
    record(input: AiEventInput): AiEvent {
      const event: AiEvent = {
        ts: now(),
        traceId: randomBytes(16).toString('hex'),
        op: input.op,
        roomHash: hash(input.roomId),
        outcome: input.outcome,
        latencyMs: Math.max(0, Math.round(input.latencyMs)),
        inputTokens: input.usage?.input ?? 0,
        outputTokens: input.usage?.output ?? 0,
        ...(input.reason ? { reason: input.reason } : {}),
      }
      events.push(event)
      log(JSON.stringify({ level: 'info', event: 'ai.request', ...event, ts: new Date(event.ts).toISOString() }))
      return event
    },
    events: () => events.all(),
    sample(state: Omit<StateSample, 'ts'>) {
      states.push({ ts: now(), ...state })
    },
    samples: () => states.all(),
    summary(windowMs = 60_000) {
      const since = now() - windowMs
      const recent = events.all().filter(e => e.ts >= since)
      const measured = recent.filter(e => e.outcome === 'ok' || e.outcome === 'error').map(e => e.latencyMs).sort((a, b) => a - b)
      return {
        windowMs,
        requests: recent.length,
        errors: recent.filter(e => e.outcome === 'error').length,
        rejected: recent.filter(e => e.outcome === 'rejected').length,
        p50Ms: percentile(measured, 0.5),
        p95Ms: percentile(measured, 0.95),
      }
    },
  }
}

export type Telemetry = ReturnType<typeof createTelemetry>

/** Mean event-loop delay since the previous read, in milliseconds. */
export function createLagMonitor() {
  const histogram = monitorEventLoopDelay({ resolution: 20 })
  histogram.enable()
  return {
    read(): number {
      const mean = histogram.mean / 1e6
      histogram.reset()
      return Number.isFinite(mean) ? mean : 0
    },
    stop: () => histogram.disable(),
  }
}
