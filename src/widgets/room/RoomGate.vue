<script setup lang="ts">
// Decides between the entry form, a refusal and the room itself.
import { clearAccess, loadAccess, saveAccess } from '../../entities/participant/session'
import EntryForm from '../../features/room-entry/EntryForm.vue'
import { joinRoom } from '../../shared/api/rooms'
import RoomView from './RoomView.vue'
import type { ApiErrorCode, Entry, RoomAccess } from '../../../shared/contracts/rest'

const props = defineProps<{ roomId: string }>()

// Session storage exists only in the browser, so the view is decided after mount.
const ready = ref(false)
const access = ref<RoomAccess | null>(null)
const pending = ref(false)
const error = ref<string | null>(null)
const blocked = ref<ApiErrorCode | null>(null)

onMounted(() => {
  access.value = loadAccess(props.roomId)
  ready.value = true
})

function rejoin() {
  clearAccess(props.roomId)
  access.value = null
}

async function join(entry: Entry) {
  pending.value = true
  error.value = null
  const result = await joinRoom(props.roomId, entry)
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
  <RoomView v-if="ready && access" :access="access" @rejoin="rejoin" />
  <main v-else class="flex flex-1 items-center justify-center py-8">
    <section v-if="ready && blocked" class="panel flex w-full max-w-lg flex-col gap-4" role="alert">
      <p class="label text-danger">{{ blocked === 'ROOM_FULL' ? '403 // ROOM_FULL' : '404 // ROOM_NOT_FOUND' }}</p>
      <h1 class="font-display text-2xl uppercase">{{ blocked === 'ROOM_FULL' ? 'Кімната заповнена' : 'Кімнату не знайдено' }}</h1>
      <p class="text-muted">
        {{ blocked === 'ROOM_FULL' ? 'У кімнаті вже двоє учасників.' : 'Її не існує або минуло 60 хвилин.' }}
      </p>
      <NuxtLink to="/" class="cta text-center">Нова кімната</NuxtLink>
    </section>

    <section v-else-if="ready" class="panel flex w-full max-w-lg flex-col gap-4">
      <p class="label text-accent">// INVITATION</p>
      <h1 class="font-display text-2xl uppercase">Приєднатися до кімнати</h1>
      <EntryForm submit-label="Join room" :pending="pending" :error="error" @submit="join" />
    </section>
  </main>
</template>
