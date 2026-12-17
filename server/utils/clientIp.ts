import { isIP } from 'node:net'

// Trust a single canonical address only behind a verified, header-replacing ingress.
export function clientIp(socket: string, forwarded: string | undefined, verified: boolean) {
  if (!verified || !forwarded || !isIP(forwarded)) return socket
  return isIP(forwarded) === 6 ? new URL(`http://[${forwarded}]`).hostname : forwarded
}
