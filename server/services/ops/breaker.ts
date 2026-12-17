// Circuit breaker for the AI provider. In memory, one per process.
export type BreakerState = 'closed' | 'open' | 'half-open'

interface Options { threshold?: number, cooldownMs?: number, now?: () => number }

export function createBreaker({ threshold = 5, cooldownMs = 30_000, now = Date.now }: Options = {}) {
  let failures = 0
  let openedAt: number | null = null
  let probeAt: number | null = null

  function state(): BreakerState {
    if (openedAt === null) return 'closed'
    return probeAt === null ? 'open' : 'half-open'
  }

  return {
    state,
    /** True when a call may go to the model. After the cooldown exactly one probe is let through. */
    allow(): boolean {
      if (openedAt === null) return true
      const at = now()
      // A probe that never reported back must not keep the breaker shut forever.
      const since = probeAt ?? openedAt
      if (at - since < cooldownMs) return false
      probeAt = at
      return true
    },
    success() {
      // A late success from before the breaker opened must not close it early.
      if (openedAt !== null && probeAt === null) return
      failures = 0
      openedAt = probeAt = null
    },
    failure() {
      if (probeAt !== null) {
        openedAt = now()
        probeAt = null
        return
      }
      failures++
      if (failures >= threshold && openedAt === null) openedAt = now()
    },
    /** The probe ended without telling anything about the provider (cancelled, or refused by a limit). */
    cancel() {
      if (probeAt !== null) probeAt = null
    },
  }
}
