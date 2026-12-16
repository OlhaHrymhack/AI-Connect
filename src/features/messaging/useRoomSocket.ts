import { useRoomStore } from '../../entities/room/store'
import { roomStatus, type Phase } from '../../entities/room/model'
import { createRoomController } from './controller'
import type { RoomAccess } from '../../../shared/contracts/rest'

interface MediaSession {
  prepare: () => Promise<void>
  receive: NonNullable<Parameters<typeof createRoomController>[0]['onMediaEvent']>
  disconnect: () => void
  stopMedia: () => void
}

export function useRoomSocket(access: RoomAccess, media: MediaSession) {
  const store = useRoomStore()
  const phase = ref<Phase>('connecting')
  let room: ReturnType<typeof createRoomController> | null = null

  let disposed = false
  onMounted(async () => {
    store.reset()
    await media.prepare()
    if (disposed) return
    room = createRoomController({
      url: `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`,
      auth: { roomId: access.roomId, token: access.token },
      state: () => store.state,
      apply: store.apply,
      onMediaEvent: media.receive,
      onPhase: (next) => {
        phase.value = next
        if (next === 'expired' || next === 'unauthorized' || next === 'replaced') media.stopMedia()
        else if (next !== 'online') media.disconnect()
      },
      network: window,
    })
    room.start()
  })

  onBeforeUnmount(() => {
    disposed = true
    room?.stop()
  })

  return {
    phase,
    status: computed(() => roomStatus(store.state, phase.value)),
    send: (text: string) => room?.send(text),
    setConsent: (consentToAi: boolean) => room?.setConsent(consentToAi),
    retry: () => room?.retry(),
  }
}
