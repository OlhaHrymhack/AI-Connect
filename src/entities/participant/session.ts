// The token stays in this tab only and never appears in a URL.
// Expiry is decided by the server: the client clock may be wrong.
import type { RoomAccess } from '../../../shared/contracts/rest'

const key = (roomId: string) => `ai-connect:room:${roomId}`
// Used when the browser refuses storage; it lasts until a reload.
const memory = new Map<string, RoomAccess>()

export function saveAccess(access: RoomAccess): void {
  memory.set(access.roomId, access)
  try {
    sessionStorage.setItem(key(access.roomId), JSON.stringify(access))
  }
  catch { /* the in-memory copy still works */ }
}

export function loadAccess(roomId: string): RoomAccess | null {
  try {
    const stored = JSON.parse(sessionStorage.getItem(key(roomId)) ?? 'null') as RoomAccess | null
    if (stored) return stored
  }
  catch { /* fall through */ }
  return memory.get(roomId) ?? null
}

export function clearAccess(roomId: string): void {
  memory.delete(roomId)
  try {
    sessionStorage.removeItem(key(roomId))
  }
  catch { /* nothing to remove */ }
}
