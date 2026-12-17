<script setup lang="ts">
import DemoRoom from '../../src/widgets/room/DemoRoom.vue'
import { createDemo } from '../../src/shared/api/rooms'
import { useI18n } from '../../src/shared/i18n/useI18n'
import type { Language, RoomAccess } from '../../shared/contracts/rest'

const { locale, t } = useI18n()

const access = ref<RoomAccess | null>(null)
const pending = ref(true)
const key = 'ai-connect:demo'
function remember(value: RoomAccess | null) {
  access.value = value
  try {
    if (value) sessionStorage.setItem(key, JSON.stringify(value))
    else sessionStorage.removeItem(key)
  }
  catch { /* The session still works until reload if storage is unavailable. */ }
}

onMounted(() => {
  try {
    const saved = JSON.parse(sessionStorage.getItem(key) ?? 'null') as RoomAccess | null
    if (saved && saved.expiresAt > Date.now()) access.value = saved
    else remember(null)
  }
  catch { remember(null) }
  pending.value = false
})
const error = ref<'rateLimited' | 'failed' | null>(null)
const language = ref<Language>(locale.value)
// A stored interface language is applied after hydration; keep the selection in step with it.
watch(locale, (value) => { language.value = value })

async function start() {
  if (pending.value) return
  pending.value = true
  error.value = null
  const result = await createDemo({ name: 'Demo', language: language.value, consentToAi: false })
  if (result.ok) remember(result.access)
  else error.value = result.error.code === 'RATE_LIMITED' ? 'rateLimited' : 'failed'
  pending.value = false
}
</script>

<template>
  <main class="grid flex-1 content-start gap-4 py-6 lg:grid-cols-12">
    <section class="panel flex min-w-0 flex-col gap-5 self-start lg:col-span-5">
      <p class="label text-accent">// DEMO · MOCK PEER</p>
      <h1 class="font-display text-2xl uppercase">{{ t('demo.title') }}</h1>
      <p class="text-muted">{{ t('demo.text') }}</p>
      <template v-if="!access">
        <p class="label">{{ t('demo.chooseLanguage') }}</p>
        <div class="grid grid-cols-2 gap-2">
          <button type="button" class="choice" :disabled="pending" :aria-pressed="language === 'uk'" @click="language = 'uk'">{{ t('demo.langUk') }}</button>
          <button type="button" class="choice" :disabled="pending" :aria-pressed="language === 'en'" @click="language = 'en'">{{ t('demo.langEn') }}</button>
        </div>
        <button type="button" class="cta" :disabled="pending" @click="start">{{ pending ? t('demo.creating') : t('demo.start') }}</button>
        <p v-if="error" role="alert" class="text-danger">{{ t(error === 'rateLimited' ? 'demo.rateLimited' : 'demo.failed') }}</p>
      </template>
      <button v-else type="button" class="choice" @click="remember(null)">{{ t('demo.end') }}</button>
      <NuxtLink class="text-sm text-muted underline" to="/">{{ t('demo.back') }}</NuxtLink>
    </section>
    <DemoRoom v-if="access" :access="access" @expired="remember(null)" />
    <section v-else class="panel flex flex-col gap-5 lg:col-span-7">
      <h2 class="label text-accent">{{ t('demo.how') }}</h2>
      <ol class="flex list-decimal flex-col gap-4 pl-5 marker:text-accent">
        <li>{{ t('demo.step1') }}</li>
        <li>{{ t('demo.step2') }}</li>
        <li>{{ t('demo.step3') }}</li>
      </ol>
    </section>
  </main>
</template>
