<script setup lang="ts">
import type { ChatMessage, Translation } from '../../../shared/contracts/ws'
import type { RoomAccess } from '../../../shared/contracts/rest'
import type { MessageKey } from '../../shared/i18n/messages'
import { useI18n } from '../../shared/i18n/useI18n'

const props = defineProps<{ message: ChatMessage, access: RoomAccess, online: boolean, hasRecipient: boolean }>()
const { t } = useI18n()
const translated = ref(props.message.senderId !== props.access.participantId)
const result = computed(() => props.message.translation)
const busy = ref(false)
const error = ref<'unavailable' | 'request' | null>(null)
const reasons: Record<NonNullable<Translation['reason']>, MessageKey> = {
  demo: 'reason.demo',
  same_language: 'reason.same_language',
  no_consent: 'reason.no_consent',
  no_recipient: 'reason.no_recipient',
  rate_limited: 'reason.rate_limited',
  truncated: 'reason.truncated',
  timeout: 'reason.timeout',
  upstream: 'reason.upstream',
  unavailable: 'reason.unavailable',
}
const canRetry = computed(() => props.message.aiAllowed && props.hasRecipient
  && (result.value.status === 'failed' || result.value.reason === 'no_recipient'))

watch(result, () => { error.value = null })

async function retry() {
  if (busy.value || !canRetry.value || !props.online) return
  busy.value = true
  error.value = null
  try {
    const response = await fetch('/api/ai/translate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${props.access.token}` },
      body: JSON.stringify({ roomId: props.access.roomId, messageId: props.message.id }),
    })
    if (!response.ok && canRetry.value) error.value = 'unavailable'
  }
  catch {
    error.value = 'request'
  }
  finally {
    busy.value = false
  }
}
</script>

<template>
  <p class="wrap-anywhere whitespace-pre-wrap">{{ result.status === 'completed' && translated ? result.text : message.text }}</p>
  <div class="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted" :data-translation="result.status">
    <span v-if="result.status === 'pending'" role="status">{{ t('message.pending') }}</span>
    <template v-else-if="result.status === 'completed'">
      <span>{{ t(translated ? 'message.translated' : 'message.original') }}</span>
      <button type="button" class="cursor-pointer text-accent-soft underline underline-offset-2" @click="translated = !translated">
        {{ t(translated ? 'message.showOriginal' : 'message.showTranslation') }}
      </button>
    </template>
    <template v-else>
      <span>{{ t(result.status === 'failed' ? 'message.failed' : 'message.skipped') }} · {{ result.reason && t(reasons[result.reason]) }}</span>
      <button v-if="canRetry" type="button" class="cursor-pointer text-accent-soft underline underline-offset-2 disabled:opacity-50" :disabled="!online || busy" @click="retry">
        {{ t(result.status === 'failed' ? 'message.retry' : 'message.translate') }}
      </button>
      <span v-if="error" role="alert">{{ t(error === 'unavailable' ? 'message.unavailableNow' : 'message.requestFailed') }}</span>
    </template>
  </div>
</template>
