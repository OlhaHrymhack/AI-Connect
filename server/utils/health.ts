export function healthPayload(env: Record<string, string | undefined>) {
  return { status: 'ok' as const, commit: env.RENDER_GIT_COMMIT || env.GIT_COMMIT || 'unknown' }
}
