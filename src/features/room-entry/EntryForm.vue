<script setup lang="ts">
import { EntrySchema, type Entry, type Language } from '../../../shared/contracts/rest'
import { LIMITS } from '../../../shared/contracts/limits'
import { useI18n } from '../../shared/i18n/useI18n'

const props = defineProps<{ submitLabel: string, pending: boolean, error: string | null }>()
const emit = defineEmits<{ submit: [entry: Entry] }>()

const { locale, setLocale, t } = useI18n()
const name = ref('')
// The language chosen here is also the interface language, so the form starts from the current one.
const language = ref<Language>(locale.value)
// The header switch changes both together.
watch(locale, (value) => { language.value = value })
const consentToAi = ref(false)
const invalidName = ref(false)
// Until Vue takes over, a click would submit natively and put the name into the URL.
const mounted = ref(false)
onMounted(() => { mounted.value = true })

const languages = computed<{ value: Language, label: string }[]>(() => [
  { value: 'uk', label: t('entry.langUk') },
  { value: 'en', label: t('entry.langEn') },
])

function choose(value: Language) {
  language.value = value
  setLocale(value)
}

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
      <span class="label">{{ t('entry.name') }}</span>
      <input
        v-model="name"
        class="field"
        name="name"
        autocomplete="nickname"
        :placeholder="t('entry.namePlaceholder')"
        :maxlength="LIMITS.nameLength"
        :aria-invalid="invalidName"
      >
      <span v-if="invalidName" role="alert" class="text-sm text-danger">{{ t('entry.nameError') }}</span>
    </label>

    <fieldset class="flex flex-col gap-1">
      <legend class="label mb-1">{{ t('entry.language') }}</legend>
      <div class="grid grid-cols-2 gap-2">
        <button
          v-for="option in languages"
          :key="option.value"
          type="button"
          class="choice"
          :aria-pressed="language === option.value"
          @click="choose(option.value)"
        >
          {{ option.label }}
        </button>
      </div>
    </fieldset>

    <label class="flex items-start gap-2 text-sm text-muted">
      <input v-model="consentToAi" type="checkbox" class="mt-1 size-4 accent-accent">
      <span>{{ t('entry.consent') }}</span>
    </label>

    <p v-if="error" role="alert" class="rounded-sm border border-danger px-3 py-2 text-sm text-danger">{{ error }}</p>

    <button type="submit" class="cta" :disabled="pending || !mounted">{{ pending ? '…' : submitLabel }}</button>
    </fieldset>
  </form>
</template>
