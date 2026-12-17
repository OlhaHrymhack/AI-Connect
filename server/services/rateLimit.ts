/** Sliding window in memory; counters reset when the process restarts. */
export function createRateLimiter(max: number, windowMs: number, now: () => number = Date.now) {
  const hits = new Map<string, number[]>()
  const recent = (key: string) => (hits.get(key) ?? []).filter((at) => now() - at < windowMs)

  return {
    take(key: string): boolean {
      const list = recent(key)
      const allowed = list.length < max
      if (allowed) list.push(now())
      hits.set(key, list)
      return allowed
    },
    sweep(): void {
      for (const key of hits.keys()) if (!recent(key).length) hits.delete(key)
    },
  }
}
