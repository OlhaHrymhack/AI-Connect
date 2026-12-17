<script setup lang="ts">
import DemoRoom from '../../src/widgets/room/DemoRoom.vue'
import { createDemo } from '../../src/shared/api/rooms'
import type { Language, RoomAccess } from '../../shared/contracts/rest'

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
const error = ref('')
const language = ref<Language>('uk')

async function start() {
  if (pending.value) return
  pending.value = true
  error.value = ''
  const result = await createDemo({ name: 'Demo', language: language.value, consentToAi: false })
  if (result.ok) remember(result.access)
  else error.value = result.error.code === 'RATE_LIMITED' ? 'Вичерпано ліміт кімнат. Спробуйте пізніше.' : 'Не вдалося створити демо.'
  pending.value = false
}
</script>

<template>
  <main class="grid flex-1 content-start gap-4 py-6 lg:grid-cols-12">
    <section class="panel flex min-w-0 flex-col gap-5 self-start lg:col-span-5">
      <p class="label text-accent">// DEMO · MOCK PEER</p>
      <h1 class="font-display text-2xl uppercase">Переклад і AI Copilot</h1>
      <p class="text-muted">
        Alex і два початкові повідомлення — вигадані приклади. Камера й мікрофон не потрібні.
        Після вашої згоди переклад і підказки використовують OpenAI.
      </p>
      <template v-if="!access">
        <p class="label">Оберіть свою мову</p>
        <div class="grid grid-cols-2 gap-2">
          <button type="button" class="choice" :disabled="pending" :aria-pressed="language === 'uk'" @click="language = 'uk'">Українська</button>
          <button type="button" class="choice" :disabled="pending" :aria-pressed="language === 'en'" @click="language = 'en'">English</button>
        </div>
        <button type="button" class="cta" :disabled="pending" @click="start">{{ pending ? 'Створюємо…' : 'Почати демо' }}</button>
        <p v-if="error" role="alert" class="text-danger">{{ error }}</p>
      </template>
      <button v-else type="button" class="choice" @click="remember(null)">Завершити демо</button>
      <NuxtLink class="text-sm text-muted underline" to="/">До відеокімнат</NuxtLink>
    </section>
    <DemoRoom v-if="access" :access="access" @expired="remember(null)" />
    <section v-else class="panel flex flex-col gap-5 lg:col-span-7">
      <h2 class="label text-accent">// Як спробувати</h2>
      <ol class="flex list-decimal flex-col gap-4 pl-5 marker:text-accent">
        <li>Увімкніть згоду в демо-кімнаті.</li>
        <li>Напишіть повідомлення й відкрийте його переклад мовою Alex.</li>
        <li>Виберіть «Відповідь» або «Тема». Додайте підказку в чернетку й відредагуйте перед надсиланням.</li>
      </ol>
    </section>
  </main>
</template>
