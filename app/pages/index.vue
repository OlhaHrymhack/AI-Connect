<script setup lang="ts">
import { saveAccess } from '../../src/entities/participant/session'
import EntryForm from '../../src/features/room-entry/EntryForm.vue'
import { createRoom } from '../../src/shared/api/rooms'
import { ROOM_ID, type Entry } from '../../shared/contracts/rest'

const pending = ref(false)
const error = ref<string | null>(null)
const code = ref('')
const codeError = ref(false)
const mounted = ref(false)
onMounted(() => { mounted.value = true })

async function create(entry: Entry) {
  pending.value = true
  error.value = null
  const result = await createRoom(entry)
  pending.value = false
  if (!result.ok) {
    error.value = result.error.message
    return
  }
  saveAccess(result.access)
  await navigateTo(`/room/${result.access.roomId}`)
}

async function openByCode() {
  const id = code.value.trim().toLowerCase()
  codeError.value = !ROOM_ID.test(id)
  if (!codeError.value) await navigateTo(`/room/${id}`)
}
</script>

<template>
  <main class="grid flex-1 items-center gap-8 py-8 lg:grid-cols-12">
    <section class="panel relative flex flex-col gap-6 overflow-hidden bg-well lg:col-span-7">
      <div class="label flex flex-col tabular-nums" aria-hidden="true">
        <span>35°01'10.7"N</span>
        <span>33°12'34.4"E</span>
      </div>
      <p class="label text-accent">// VIDEO CHATTING</p>
      <h1 class="font-display text-3xl uppercase text-balance lg:text-5xl">Video calls without language barriers.</h1>
      <p class="max-w-prose text-muted">
        Приватні 1-на-1 відеокімнати з прямим WebRTC-потоком, асинхронним AI-перекладом чату (UK/EN) та потоковим AI Copilot.
      </p>
      <NuxtLink to="/demo" class="choice self-start text-accent-soft">Демо AI без співрозмовника →</NuxtLink>
      <p class="label border-t border-line pt-3">Max 2 participants · 60 min room TTL · Nuxt 4 + Nitro + OpenAI</p>
    </section>

    <section class="panel flex flex-col gap-6 lg:col-span-5">
      <div class="border-b border-line pb-4">
        <p class="label text-accent">// ROUTE: /</p>
        <h2 class="font-display text-xl uppercase">Start a private room</h2>
      </div>
      <EntryForm submit-label="Create room & get link" :pending="pending" :error="error" @submit="create" />
      <form class="flex flex-col gap-2 border-t border-line pt-4" novalidate @submit.prevent="openByCode">
        <label for="code" class="label">Or join with invite code</label>
        <div class="flex gap-2">
          <input id="code" v-model="code" class="field min-w-0 flex-1 font-mono" autocomplete="off" placeholder="12 characters" :aria-invalid="codeError">
          <button type="submit" class="choice" :disabled="!mounted">Join</button>
        </div>
        <p v-if="codeError" role="alert" class="text-sm text-danger">Код складається з 12 літер і цифр.</p>
      </form>
    </section>
  </main>
</template>
