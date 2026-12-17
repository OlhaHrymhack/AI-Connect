import type { ApiError, ApiErrorCode, Entry, RoomAccess } from '../../../shared/contracts/rest'

/** `UNREACHABLE` is produced here, when no answer came from the server at all. */
export interface RoomError { code: ApiErrorCode | 'UNREACHABLE', message: string }
type Result = { ok: true, access: RoomAccess } | { ok: false, error: RoomError }

async function post(url: string, entry: Entry & { demo?: boolean }): Promise<Result> {
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(entry),
    })
    const data = await response.json()
    return response.ok ? { ok: true, access: data as RoomAccess } : { ok: false, error: data as ApiError }
  }
  catch {
    return { ok: false, error: { code: 'UNREACHABLE', message: 'The server is unreachable.' } }
  }
}

export const createDemo = (entry: Entry) => post('/api/rooms', { ...entry, demo: true })
export const createRoom = (entry: Entry) => post('/api/rooms', entry)
export const joinRoom = (roomId: string, entry: Entry) => post(`/api/rooms/${encodeURIComponent(roomId)}/join`, entry)
