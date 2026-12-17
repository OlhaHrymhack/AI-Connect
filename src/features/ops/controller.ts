import { OpsSnapshotSchema, type OpsSnapshot } from '../../../shared/contracts/ops'

export type OpsStatus = 'idle' | 'connecting' | 'live' | 'unauthorized' | 'unavailable' | 'busy' | 'error'
export interface OpsState { status: OpsStatus, snapshot: OpsSnapshot | null }

interface Options {
  fetch: typeof fetch
  onChange: (state: OpsState) => void
  url?: string
}

// A snapshot is a few kilobytes; anything near this is not one.
const MAX_BUFFER = 1_000_000
const REFUSED: Record<number, OpsStatus> = { 401: 'unauthorized', 404: 'unavailable', 429: 'busy' }

/**
 * Reads the ops stream. No DOM here, so every state is tested with a fake fetch.
 * The token lives only in the request header of one call: it is not kept, stored or put in a URL.
 * The client never reconnects by itself: a lost stream is shown as an error and the person decides.
 */
export function createOpsClient({ fetch, onChange, url = '/api/ops/stream' }: Options) {
  let current: AbortController | null = null

  const publish = (status: OpsStatus, snapshot: OpsSnapshot | null = null) => onChange({ status, snapshot })

  /** One SSE message to a snapshot, or null when it is not a valid snapshot. */
  function parse(message: string): OpsSnapshot | null {
    // The space after the colon is optional in SSE.
    const data = message.split('\n').filter(line => line.startsWith('data:')).map(line => line.slice(5).replace(/^ /, '')).join('\n')
    if (!data || !/(^|\n)event: ?snapshot(\n|$)/.test(message)) return null
    try {
      const result = OpsSnapshotSchema.safeParse(JSON.parse(data))
      return result.success ? result.data : null
    }
    catch {
      return null
    }
  }

  function disconnect() {
    const active = current
    current = null
    active?.abort()
    publish('idle')
  }

  async function connect(token: string): Promise<void> {
    current?.abort()
    const mine = new AbortController()
    current = mine
    const fail = (status: OpsStatus) => {
      if (current !== mine) return
      current = null
      mine.abort()
      publish(status)
    }
    publish('connecting')
    let response: Response
    try {
      response = await fetch(url, { headers: { 'x-ops-token': token }, signal: mine.signal, cache: 'no-store', credentials: 'omit', redirect: 'error' })
    }
    catch {
      if (!mine.signal.aborted) fail('error')
      return
    }
    if (mine.signal.aborted) return
    const refused = REFUSED[response.status]
    if (refused || !response.ok || !response.body) return fail(refused ?? 'error')

    const reader = response.body.getReader()
    // Closing the page must end the read at once, whatever the fetch implementation does with the signal.
    mine.signal.addEventListener('abort', () => { void reader.cancel().catch(() => {}) }, { once: true })
    const decoder = new TextDecoder()
    let buffer = ''
    try {
      for (;;) {
        const { done, value } = await reader.read()
        if (mine.signal.aborted) return
        if (done) break
        // A proxy may rewrite line ends; a CR that ends a chunk waits for its LF in the next one.
        buffer = (buffer + decoder.decode(value, { stream: true })).replace(/\r\n/g, '\n')
        if (buffer.length > MAX_BUFFER) return fail('error')
        let end = buffer.indexOf('\n\n')
        while (end >= 0) {
          const message = buffer.slice(0, end)
          buffer = buffer.slice(end + 2)
          if (message.trim()) {
            const snapshot = parse(message)
            if (!snapshot) return fail('error')
            if (current === mine) publish('live', snapshot)
          }
          end = buffer.indexOf('\n\n')
        }
      }
    }
    catch {
      if (!mine.signal.aborted) fail('error')
      return
    }
    // The server ended the stream while we were still listening.
    fail('error')
  }

  return { connect, disconnect }
}
