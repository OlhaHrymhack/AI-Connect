import { createIceServers } from '../services/ice'
// The single process-wide room state.
import { createRealtime } from '../services/realtime'
import { createRoomApi } from '../services/roomApi'
import { createRoomStore } from '../services/rooms'

export const roomStore = createRoomStore()
export const roomApi = createRoomApi({ store: roomStore, allowedOrigin: () => useRuntimeConfig().allowedOrigin })

export const realtime = createRealtime({ store: roomStore, iceServers: () => createIceServers(useRuntimeConfig()) })

// Sockets first: they must learn about expiry before the room is deleted.
setInterval(() => {
  realtime.sweep()
  roomApi.sweep()
}, 10_000).unref()
