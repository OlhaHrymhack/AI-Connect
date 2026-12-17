<script setup lang="ts">
import { EntrySchema, type Entry, type Language } from '../../../shared/contracts/rest'
import { LIMITS } from '../../../shared/contracts/limits'

const props = defineProps<{ submitLabel: string, pending: boolean, error: string | null }>()
const emit = defineEmits<{ submit: [entry: Entry] }>()

const name = ref('')
const language = ref<Language>('uk')
const consentToAi = ref(false)
const invalidName = ref(false)
// Until Vue takes over, a click would submit natively and put the name into the URL.
const mounted = ref(false)
onMounted(() => { mounted.value = true })

const languages: { value: Language, label: string }[] = [
  { value: 'uk', label: 'UK · Українська' },
  { value: 'en', label: 'EN · English' },
]

function send() {
  const entry = EntrySchema.safeParse({ name: name.value, language: language.value, consentToAi: consentToAi.value })
  invalidName.value = !entry.success
  if (entry.success && !props.pending) emit('submit', entry.data)
}
</script>

<template>
  <form class="flex flex-col gap-4" novalidate @submit.prevent="send">
    <!-- Nothing typed before hydration would survive it. -->
    <fieldset class="contents" :disabled="!mounted">
    <label class="flex flex-col gap-1">
      <span class="label">Your Display Name</span>
      <input
        v-model="name"
        class="field"
        name="name"
        autocomplete="nickname"
        placeholder="Enter your name"
        :maxlength="LIMITS.nameLength"
        :aria-invalid="invalidName"
      >
      <span v-if="invalidName" role="alert" class="text-sm text-danger">Вкажіть ім'я: 1–40 символів.</span>
    </label>

    <fieldset class="flex flex-col gap-1">
      <legend class="label mb-1">Preferred Language (Auto-Translate Target)</legend>
      <div class="grid grid-cols-2 gap-2">
        <button
          v-for="option in languages"
          :key="option.value"
          type="button"
          class="choice"
          :aria-pressed="language === option.value"
          @click="language = option.value"
        >
          {{ option.label }}
        </button>
      </div>
    </fieldset>

    <label class="flex items-start gap-2 text-sm text-muted">
      <input v-model="consentToAi" type="checkbox" class="mt-1 size-4 accent-accent">
      <span>Дозволяю AI-переклад і Copilot: тексти моїх повідомлень надсилаються в OpenAI. Без згоди чат і відео працюють.</span>
    </label>

    <p v-if="error" role="alert" class="rounded-sm border border-danger px-3 py-2 text-sm text-danger">{{ error }}</p>

    <button type="submit" class="cta" :disabled="pending || !mounted">{{ pending ? '…' : submitLabel }}</button>
    </fieldset>
  </form>
</template>
