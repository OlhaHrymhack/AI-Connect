import { applyServerEvent, createRoomState } from './model'
import type { ServerEvent } from '../../../shared/contracts/ws'

export const useRoomStore = defineStore('room', () => {
  const state = ref(createRoomState())
  return {
    state,
    apply: (event: ServerEvent) => applyServerEvent(state.value, event),
    reset: () => { state.value = createRoomState() },
  }
})
