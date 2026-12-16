<script setup lang="ts">
import { loadAccess, saveAccess } from '../../../src/entities/participant/session'
import EntryForm from '../../../src/features/room-entry/EntryForm.vue'
import { joinRoom } from '../../../src/shared/api/rooms'
import type { ApiErrorCode, Entry, RoomAccess } from '../../../shared/contracts/rest'

const route = useRoute()
const roomId = String(route.params.id)

// Session storage exists only in the browser, so the view is decided after mount.
const ready = ref(false)
const access = ref<RoomAccess | null>(null)
const pending = ref(false)
const error = ref<string | null>(null)
const blocked = ref<ApiErrorCode | null>(null)
const inviteLink = ref('')

onMounted(() => {
  access.value = loadAccess(roomId)
  inviteLink.value = `${location.origin}/room/${encodeURIComponent(roomId)}`
  ready.value = true
})

async function join(entry: Entry) {
  pending.value = true
  error.value = null
  const result = await joinRoom(roomId, entry)
  pending.value = false
  if (result.ok) {
    saveAccess(result.access)
    access.value = result.access
    return
  }
  if (result.error.code === 'ROOM_FULL' || result.error.code === 'ROOM_NOT_FOUND') blocked.value = result.error.code
  else error.value = result.error.message
}
</script>

<template>
  <main class="flex flex-1 items-center justify-center py-8">
    <section v-if="ready && blocked" class="panel flex w-full max-w-lg flex-col gap-4" role="alert">
      <p class="label text-danger">{{ blocked === 'ROOM_FULL' ? '403 // ROOM_FULL' : '404 // ROOM_NOT_FOUND' }}</p>
      <h1 class="font-display text-2xl uppercase">{{ blocked === 'ROOM_FULL' ? 'Кімната заповнена' : 'Кімнату не знайдено' }}</h1>
      <p class="text-muted">
        {{ blocked === 'ROOM_FULL' ? 'У кімнаті вже двоє учасників.' : 'Її не існує або минуло 60 хвилин.' }}
      </p>
      <NuxtLink to="/" class="cta text-center">Нова кімната</NuxtLink>
    </section>

    <section v-else-if="ready && access" class="panel flex w-full max-w-lg flex-col gap-4">
      <p class="label text-success">// ROOM READY</p>
      <h1 class="font-display text-2xl uppercase">Запросіть співрозмовника</h1>
      <p class="label">Invitation link</p>
      <p class="field break-all font-mono" data-testid="invite-link">{{ inviteLink }}</p>
      <p class="text-sm text-muted">Чат і відео з'являться тут у наступних задачах.</p>
    </section>

    <section v-else-if="ready" class="panel flex w-full max-w-lg flex-col gap-4">
      <p class="label text-accent">// INVITATION</p>
      <h1 class="font-display text-2xl uppercase">Приєднатися до кімнати</h1>
      <EntryForm submit-label="Join room" :pending="pending" :error="error" @submit="join" />
    </section>
  </main>
</template>
