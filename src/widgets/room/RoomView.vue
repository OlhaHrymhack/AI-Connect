<script setup lang="ts">
import { useRoomStore } from '../../entities/room/store'
import { useWebRtc } from '../../features/call/useWebRtc'
import { useRoomSocket } from '../../features/messaging/useRoomSocket'
import ChatPanel from '../chat/ChatPanel.vue'
import InvitePanel from './InvitePanel.vue'
import type { RoomAccess } from '../../../shared/contracts/rest'

const props = defineProps<{ access: RoomAccess }>()
const emit = defineEmits<{ rejoin: [] }>()

const store = useRoomStore()
const call = useWebRtc()
const { local, remote } = call
const { phase, status, send, setConsent, retry } = useRoomSocket(props.access, call)

const self = computed(() => store.state.participants.find(p => p.id === store.state.selfId))
const peer = computed(() => store.state.participants.find(p => p.id !== store.state.selfId))
const online = computed(() => phase.value === 'online')

// The box shows what the server confirmed, not what was clicked: a lost revocation must not look done.
function toggleConsent(box: HTMLInputElement) {
  const wanted = box.checked
  box.checked = self.value?.consentToAi ?? false
  setConsent(wanted)
}

const labels = { waiting: 'Чекаємо на співрозмовника', connected: 'Співрозмовник на зв\'язку', disconnected: 'Немає зв\'язку', error: 'Помилка' }
const reasons: Partial<Record<typeof phase.value, string>> = {
  expired: 'Термін дії кімнати (60 хвилин) минув.',
  unauthorized: 'Сесія більше не дійсна: кімната прострочена або сервер перезапущено.',
  replaced: 'Кімнату відкрито в іншому вікні з тим самим доступом.',
}
</script>

<template>
  <main class="grid flex-1 content-start gap-4 py-6 lg:grid-cols-12">
    <section class="panel flex min-w-0 flex-col gap-4 lg:col-span-5">
      <div class="flex flex-col gap-1" role="status">
        <p class="label">Room #{{ access.roomId }}</p>
        <p
          class="font-display text-xl uppercase"
          :class="{ 'text-success': status === 'connected', 'text-danger': status === 'error' || status === 'disconnected' }"
          data-testid="status"
          :data-status="status"
        >
          {{ labels[status] }}
        </p>
        <p v-if="peer" class="wrap-anywhere text-sm text-muted">{{ peer.name }} · {{ peer.language.toUpperCase() }}</p>
        <p v-if="!online && status !== 'error'" class="text-sm text-muted">
          {{ phase === 'offline' ? 'Автоматичні спроби вичерпано.' : 'Підключення до сервера…' }}
        </p>
      </div>

      <button v-if="phase === 'offline'" type="button" class="cta" @click="retry">Підключитися знову</button>

      <div v-if="status === 'error'" class="flex flex-col gap-3" role="alert">
        <p>{{ reasons[phase] }}</p>
        <template v-if="phase === 'unauthorized'">
          <!-- The server also answers 4001 to a too slow first message, so keep the token unless asked. -->
          <button type="button" class="choice" @click="retry">Спробувати ще раз</button>
          <button type="button" class="choice" @click="emit('rejoin')">Увійти знову</button>
        </template>
        <NuxtLink to="/" class="cta text-center">Нова кімната</NuxtLink>
      </div>

      <template v-else>
        <div v-if="local || remote" class="relative aspect-video overflow-hidden rounded-sm border border-line bg-black">
          <video
            v-if="remote"
            data-testid="remote-video"
            aria-label="Співрозмовник"
            class="absolute inset-0 size-full object-contain"
            :srcObject="remote"
            autoplay
            playsinline
          />
          <video
            v-if="local"
            data-testid="local-video"
            aria-label="Ваше відео"
            class="absolute -scale-x-100 object-cover"
            :class="remote ? 'right-2 bottom-2 aspect-video w-1/3 rounded-sm border border-line' : 'inset-0 size-full'"
            :srcObject="local"
            muted
            autoplay
            playsinline
          />
        </div>
        <InvitePanel :room-id="access.roomId" />
        <label class="flex items-start gap-2 text-sm text-muted">
          <input
            type="checkbox"
            class="mt-1 size-4 accent-accent"
            :checked="self?.consentToAi ?? false"
            :disabled="!online"
            @change="toggleConsent($event.target as HTMLInputElement)"
          >
          <span>Дозволяю AI-переклад і Copilot: тексти моїх повідомлень надсилаються в OpenAI. AI context consent: <strong>{{ self?.consentToAi ? 'ON' : 'OFF' }}</strong></span>
        </label>
      </template>
    </section>

    <ChatPanel class="lg:col-span-7" :state="store.state" :online="online" @send="send" />
  </main>
</template>
