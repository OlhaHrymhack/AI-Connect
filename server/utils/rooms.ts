// The single process-wide room state.
import { createRoomApi } from '../services/roomApi'
import { createRoomStore } from '../services/rooms'

export const roomStore = createRoomStore()
export const roomApi = createRoomApi({ store: roomStore, allowedOrigin: () => useRuntimeConfig().allowedOrigin })

setInterval(() => roomApi.sweep(), 60_000).unref()
