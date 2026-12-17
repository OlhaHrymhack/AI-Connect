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

export function useRoomSocket(access: RoomAccess, media?: MediaSession) {
  const store = useRoomStore()
  const phase = ref<Phase>('connecting')
  let room: ReturnType<typeof createRoomController> | null = null

  const ended = ref(false)
  let generation = 0
  async function start() {
    const current = ++generation
    ended.value = false
    phase.value = 'connecting'
    await media?.prepare()
    if (current !== generation) return
    room = createRoomController({
      url: `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`,
      auth: { roomId: access.roomId, token: access.token },
      state: () => store.state,
      apply: store.apply,
      onMediaEvent: media?.receive,
      onPhase: (next) => {
        phase.value = next
        if (next === 'expired' || next === 'unauthorized' || next === 'replaced') media?.stopMedia()
        else if (next !== 'online') media?.disconnect()
      },
      network: window,
    })
    room.start()
  }

  function end() {
    generation++
    room?.stop()
    room = null
    media?.stopMedia()
    ended.value = true
    phase.value = 'offline'
  }

  function retry() {
    if (ended.value || phase.value === 'unauthorized') {
      end()
      return start()
    }
    if (phase.value === 'online' || phase.value === 'offline') room?.retry()
  }

  onMounted(() => {
    store.reset()
    window.addEventListener('pagehide', end)
    void start()
  })

  onBeforeUnmount(() => {
    window.removeEventListener('pagehide', end)
    end()
  })

  return {
    phase, ended, end, retry,
    status: computed(() => roomStatus(store.state, phase.value)),
    send: (text: string, voice = false) => room?.send(text, voice),
    setConsent: (consentToAi: boolean) => room?.setConsent(consentToAi),
  }
}
