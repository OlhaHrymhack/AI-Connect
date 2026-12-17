<script setup lang="ts">
import { saveAccess } from '../../src/entities/participant/session'
import HomeGuide from '../../src/features/onboarding/HomeGuide.vue'
import EntryForm from '../../src/features/room-entry/EntryForm.vue'
import { createRoom } from '../../src/shared/api/rooms'
import { errorKey } from '../../src/shared/i18n/messages'
import { useI18n } from '../../src/shared/i18n/useI18n'
import { ROOM_ID, type Entry } from '../../shared/contracts/rest'

const { t } = useI18n()

const pending = ref(false)
const errorCode = ref<string | null>(null)
const error = computed(() => errorCode.value ? t(errorKey(errorCode.value)) : null)
const code = ref('')
const codeError = ref(false)
const mounted = ref(false)
onMounted(() => { mounted.value = true })

async function create(entry: Entry) {
  pending.value = true
  errorCode.value = null
  const result = await createRoom(entry)
  pending.value = false
  if (!result.ok) {
    errorCode.value = result.error.code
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
      <p class="label text-accent">{{ t('hero.kicker') }}</p>
      <h1 class="font-display text-3xl uppercase text-balance lg:text-5xl">{{ t('hero.title') }}</h1>
      <p class="max-w-prose text-muted">{{ t('hero.text') }}</p>
      <NuxtLink to="/demo" class="choice self-start text-accent-soft">{{ t('hero.demo') }}</NuxtLink>
      <HomeGuide />
      <p class="label border-t border-line pt-3">{{ t('hero.facts') }}</p>
    </section>

    <section class="panel flex flex-col gap-6 lg:col-span-5">
      <div class="border-b border-line pb-4">
        <p class="label text-accent">// ROUTE: /</p>
        <h2 class="font-display text-xl uppercase">{{ t('home.title') }}</h2>
      </div>
      <EntryForm :submit-label="t('home.create')" :pending="pending" :error="error" @submit="create" />
      <form class="flex flex-col gap-2 border-t border-line pt-4" novalidate @submit.prevent="openByCode">
        <label for="code" class="label">{{ t('home.codeLabel') }}</label>
        <div class="flex gap-2">
          <input id="code" v-model="code" class="field min-w-0 flex-1 font-mono" autocomplete="off" :placeholder="t('home.codePlaceholder')" :aria-invalid="codeError">
          <button type="submit" class="choice" :disabled="!mounted">{{ t('home.join') }}</button>
        </div>
        <p v-if="codeError" role="alert" class="text-sm text-danger">{{ t('home.codeError') }}</p>
      </form>
    </section>
  </main>
</template>
