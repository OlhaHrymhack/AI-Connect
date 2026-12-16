// The token stays in this tab only and never appears in a URL.
import type { RoomAccess } from '../../../shared/contracts/rest'

const key = (roomId: string) => `ai-connect:room:${roomId}`

export function saveAccess(access: RoomAccess): void {
  sessionStorage.setItem(key(access.roomId), JSON.stringify(access))
}

export function loadAccess(roomId: string): RoomAccess | null {
  try {
    const access = JSON.parse(sessionStorage.getItem(key(roomId)) ?? 'null') as RoomAccess | null
    return access && access.expiresAt > Date.now() ? access : null
  }
  catch {
    return null
  }
}
