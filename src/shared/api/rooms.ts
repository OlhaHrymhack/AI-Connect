import type { ApiError, Entry, RoomAccess } from '../../../shared/contracts/rest'

type Result = { ok: true, access: RoomAccess } | { ok: false, error: ApiError }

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
    return { ok: false, error: { code: 'INVALID', message: 'The server is unreachable. Try again.' } }
  }
}

export const createDemo = (entry: Entry) => post('/api/rooms', { ...entry, demo: true })
export const createRoom = (entry: Entry) => post('/api/rooms', entry)
export const joinRoom = (roomId: string, entry: Entry) => post(`/api/rooms/${encodeURIComponent(roomId)}/join`, entry)
