<script setup lang="ts">
import type { ChatMessage, Translation } from '../../../shared/contracts/ws'
import type { RoomAccess } from '../../../shared/contracts/rest'

const props = defineProps<{ message: ChatMessage, access: RoomAccess, online: boolean, hasRecipient: boolean }>()
const translated = ref(props.message.senderId !== props.access.participantId)
const result = computed(() => props.message.translation)
const busy = ref(false)
const error = ref('')
const reasons: Record<NonNullable<Translation['reason']>, string> = {
  demo: 'Приклад · MOCK',
  same_language: 'Ви обрали ту саму мову',
  no_consent: 'Автор не надав згоди',
  no_recipient: 'Співрозмовник не в мережі',
  rate_limited: 'Вичерпано ліміт запитів',
  truncated: 'Відповідь задовга',
  timeout: 'Час очікування вичерпано',
  upstream: 'Сервіс не відповів коректно',
  unavailable: 'Сервіс не налаштовано',
}
const canRetry = computed(() => props.message.aiAllowed && props.hasRecipient
  && (result.value.status === 'failed' || result.value.reason === 'no_recipient'))

watch(result, () => { error.value = '' })

async function retry() {
  if (busy.value || !canRetry.value || !props.online) return
  busy.value = true
  error.value = ''
  try {
    const response = await fetch('/api/ai/translate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${props.access.token}` },
      body: JSON.stringify({ roomId: props.access.roomId, messageId: props.message.id }),
    })
    if (!response.ok && canRetry.value) error.value = 'Переклад зараз недоступний.'
  }
  catch {
    error.value = 'Не вдалося надіслати запит.'
  }
  finally {
    busy.value = false
  }
}
</script>

<template>
  <p class="wrap-anywhere whitespace-pre-wrap">{{ result.status === 'completed' && translated ? result.text : message.text }}</p>
  <div class="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted" :data-translation="result.status">
    <span v-if="result.status === 'pending'" role="status">Перекладаємо…</span>
    <template v-else-if="result.status === 'completed'">
      <span>{{ translated ? 'AI-переклад' : 'Оригінал' }}</span>
      <button type="button" class="cursor-pointer text-accent-soft underline underline-offset-2" @click="translated = !translated">
        {{ translated ? 'Показати оригінал' : 'Показати переклад' }}
      </button>
    </template>
    <template v-else>
      <span>{{ result.status === 'failed' ? 'Помилка перекладу' : 'Без перекладу' }} · {{ result.reason && reasons[result.reason] }}</span>
      <button v-if="canRetry" type="button" class="cursor-pointer text-accent-soft underline underline-offset-2 disabled:opacity-50" :disabled="!online || busy" @click="retry">
        {{ result.status === 'failed' ? 'Повторити переклад' : 'Перекласти' }}
      </button>
      <span v-if="error" role="alert">{{ error }}</span>
    </template>
  </div>
</template>
