/** Exact match only; a missing configuration rejects everything. */
export function isAllowedOrigin(origin: string | null | undefined, allowed: string): boolean {
  return Boolean(allowed) && origin === allowed
}
