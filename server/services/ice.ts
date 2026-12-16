import { z } from 'zod'
import type { IceServer } from '../../shared/contracts/ws'

export const stun: IceServer[] = [{ urls: ['stun:stun.cloudflare.com:3478'] }]
const turn = z.object({
  urls: z.array(z.string().regex(/^turns?:turn\.cloudflare\.com:(3478|5349|443|80)(\?transport=(udp|tcp))?$/)).min(1),
  username: z.string().min(1),
  credential: z.string().min(1),
})

export async function createIceServers(
  { turnKeyId, turnApiToken }: { turnKeyId: string, turnApiToken: string },
  request: (url: string, init: RequestInit) => Promise<Response> = fetch,
): Promise<IceServer[]> {
  if (!turnKeyId || !turnApiToken) return stun
  try {
    const response = await request(
      `https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(turnKeyId)}/credentials/generate-ice-servers`,
      {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(2500),
        headers: { Authorization: `Bearer ${turnApiToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ ttl: 3600 }),
      },
    )
    if (!response.ok) return stun
    const { iceServers } = z.object({ iceServers: z.array(z.unknown()) }).parse(await response.json())
    const servers = iceServers.flatMap((item) => {
      const parsed = turn.safeParse(item)
      return parsed.success && !JSON.stringify(parsed.data).includes(turnApiToken) ? [parsed.data] : []
    })
    return [...stun, ...servers]
  }
  catch {
    return stun
  }
}
