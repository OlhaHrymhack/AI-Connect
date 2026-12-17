import type { H3Event } from 'h3'
import { clientIp } from './clientIp'
import { LIMITS } from '../../shared/contracts/limits'

/** Reads at most the allowed number of bytes; null when the body is larger. */
function readLimitedBody(event: H3Event): Promise<string | null> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let size = 0
    event.node.req.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size <= LIMITS.maxBodyBytes) chunks.push(chunk)
    })
    event.node.req.on('end', () => resolve(size <= LIMITS.maxBodyBytes ? Buffer.concat(chunks).toString('utf8') : null))
    event.node.req.on('error', reject)
  })
}

export async function roomRequest(event: H3Event) {
  return {
    origin: getRequestHeader(event, 'origin'),
    ip: clientIp(getRequestIP(event) ?? 'unknown', getRequestHeader(event, 'cf-connecting-ip'),
      process.env.RENDER === 'true' && process.env.RENDER_VERIFIED_CLIENT_IP === 'true'),
    body: await readLimitedBody(event),
  }
}
