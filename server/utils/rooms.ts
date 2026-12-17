import { recordAi } from '../services/ai/metrics'
import { createAi } from '../services/ai/openai'
import { createTranslator } from '../services/ai/translate'
import { createIceServers } from '../services/ice'
// The single process-wide room state.
import { createRealtime } from '../services/realtime'
import { createRoomApi } from '../services/roomApi'
import { createRoomStore } from '../services/rooms'

export const roomStore = createRoomStore()
export const roomApi = createRoomApi({ store: roomStore, allowedOrigin: () => useRuntimeConfig().allowedOrigin })

let sharedAi: ReturnType<typeof createAi> | undefined
export function roomAi() {
  return sharedAi ??= createAi(useRuntimeConfig(), (id, measurement, rates) => {
    const room = roomStore.get(id)
    if (!room) return
    recordAi(room, measurement, rates)
    realtime.publishMetrics(room)
  })
}

let translator: ReturnType<typeof createTranslator> | undefined
export const realtime = createRealtime({
  store: roomStore,
  iceServers: () => createIceServers(useRuntimeConfig()),
  translate: (request) => {
    translator ??= createTranslator(roomAi())
    return translator(request)
  },
})

// Sockets first: they must learn about expiry before the room is deleted.
setInterval(() => {
  realtime.sweep()
  roomApi.sweep()
}, 10_000).unref()
