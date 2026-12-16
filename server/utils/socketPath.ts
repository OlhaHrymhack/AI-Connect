/**
 * True only for the literal path /ws. No URL normalisation on purpose: the router
 * does not normalise either, and any difference between the two would be a bypass.
 */
export function isSocketPath(url: string): boolean {
  return url.replace(/^[a-z]+:\/\/[^/?#]*/i, '').split(/[?#]/)[0] === '/ws'
}
