<script setup lang="ts">
import type { RoomAccess } from '../../../shared/contracts/rest'
import { useRoomStore } from '../../entities/room/store'
import { useRoomSocket } from '../../features/messaging/useRoomSocket'
import AiMetrics from '../chat/AiMetrics.vue'
import ChatPanel from '../chat/ChatPanel.vue'

const props = defineProps<{ access: RoomAccess }>()
const emit = defineEmits<{ expired: [] }>()
const store = useRoomStore()
const { phase, send, retry, setConsent, ended } = useRoomSocket(props.access)
const self = computed(() => store.state.participants.find(p => p.id === props.access.participantId))
const online = computed(() => phase.value === 'online')

watch(phase, (value) => {
  if (value === 'expired') emit('expired')
})

function change(box: HTMLInputElement) {
  const value = box.checked
  box.checked = !!self.value?.consentToAi
  setConsent(value)
}
</script>

<template>
  <div class="flex min-w-0 flex-col gap-3 lg:col-span-7">
    <label class="flex items-start gap-2 text-sm text-muted">
      <input type="checkbox" class="mt-1 accent-accent" :disabled="!online" :checked="!!self?.consentToAi" @change="change($event.target as HTMLInputElement)">
      Дозволяю надсилати тексти моїх повідомлень в OpenAI для перекладу й Copilot.
    </label>
    <p v-if="online" class="label text-accent">Alex · MOCK · {{ self?.language === 'uk' ? 'EN' : 'UK' }}</p>
    <button v-else-if="phase === 'offline' || ended" type="button" class="choice" @click="retry">Підключитися знову</button>
    <p v-else-if="phase === 'connecting' || phase === 'reconnecting'" role="status">Підключення…</p>
    <p v-else role="alert">Сесія недоступна. Завершіть демо й почніть знову.</p>
    <ChatPanel :state="store.state" :online="online" :access="access" @send="send" />
    <AiMetrics v-if="store.state.metrics" :metrics="store.state.metrics" class="lg:col-span-full" />
  </div>
</template>
