import { createHash, timingSafeEqual } from 'node:crypto'

export type OpsAccess = 'off' | 'unauthorized' | 'ok'
interface Config { opsEnabled?: unknown, opsToken?: unknown }
interface Headers { 'x-ops-token'?: string | undefined, authorization?: string | undefined }

const MIN_TOKEN = 16
const digest = (value: string) => createHash('sha256').update(value).digest()

/**
 * Decides who may read the ops data. Disabled (404) unless it is switched on AND a real
 * token is configured, even for a correct token. The token is read from headers only.
 */
export function opsAccess(config: Config, headers: Headers): OpsAccess {
  const token = typeof config.opsToken === 'string' ? config.opsToken : ''
  if (String(config.opsEnabled) !== 'true' || token.length < MIN_TOKEN) return 'off'
  const given = headers['x-ops-token'] ?? /^Bearer (\S+)$/i.exec(headers.authorization ?? '')?.[1]
  if (!given) return 'unauthorized'
  // Hash first so lengths match and the comparison takes the same time for every input.
  return timingSafeEqual(digest(given), digest(token)) ? 'ok' : 'unauthorized'
}
