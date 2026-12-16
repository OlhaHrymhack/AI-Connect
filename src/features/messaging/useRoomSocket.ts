import { useRoomStore } from '../../entities/room/store'
import { roomStatus, type Phase } from '../../entities/room/model'
import { createRoomController } from './controller'
import type { RoomAccess } from '../../../shared/contracts/rest'

export function useRoomSocket(access: RoomAccess) {
  const store = useRoomStore()
  const phase = ref<Phase>('connecting')
  let room: ReturnType<typeof createRoomController> | null = null

  onMounted(() => {
    store.reset()
    room = createRoomController({
      url: `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`,
      auth: { roomId: access.roomId, token: access.token },
      state: () => store.state,
      apply: store.apply,
      onPhase: (next) => { phase.value = next },
      network: window,
    })
    room.start()
  })

  onBeforeUnmount(() => room?.stop())

  return {
    phase,
    status: computed(() => roomStatus(store.state, phase.value)),
    send: (text: string) => room?.send(text),
    setConsent: (consentToAi: boolean) => room?.setConsent(consentToAi),
    retry: () => room?.retry(),
  }
}
