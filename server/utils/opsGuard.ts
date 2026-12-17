import type { H3Event } from 'h3'
import { opsAccess } from '../services/ops/access'

/** Null when the caller may read ops data; otherwise the response body (404 when off, 401 when not allowed). */
export function opsGuard(event: H3Event) {
  setResponseHeader(event, 'cache-control', 'no-store')
  // The token is read from headers only: a URL would end up in logs and history.
  const access = opsAccess(useRuntimeConfig(event), {
    'x-ops-token': getRequestHeader(event, 'x-ops-token'),
    authorization: getRequestHeader(event, 'authorization'),
  })
  if (access === 'ok') return null
  setResponseStatus(event, access === 'off' ? 404 : 401)
  return access === 'off'
    ? { code: 'NOT_FOUND', message: 'Not found.' }
    : { code: 'UNAUTHORIZED', message: 'Authentication required.' }
}
