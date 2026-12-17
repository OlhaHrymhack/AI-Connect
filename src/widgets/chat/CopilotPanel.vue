<script setup lang="ts">
import type { RoomAccess } from '../../../shared/contracts/rest'
import { LIMITS } from '../../../shared/contracts/limits'
import { useCopilot } from '../../features/copilot/useCopilot'
import { useI18n } from '../../shared/i18n/useI18n'

const props = defineProps<{ access: RoomAccess, hasContext: boolean, draft: string }>()
const emit = defineEmits<{ insert: [text: string] }>()
const { t } = useI18n()
const { text, loading, error, cancel, ask, retry } = useCopilot(props.access)
const combined = computed(() => [props.draft, text.value.replace(/[\r\n]+/g, ' ')].filter(Boolean).join(' '))
</script>

<template>
  <aside class="flex flex-col gap-2 rounded-sm border border-line bg-well p-3" aria-label="AI Copilot">
    <div class="flex flex-wrap items-center gap-2">
      <span class="label mr-auto text-accent">// AI Copilot</span>
      <button v-if="loading" type="button" class="choice" @click="cancel">{{ t('copilot.cancel') }}</button>
      <template v-else>
        <button v-if="hasContext" type="button" class="choice" @click="ask('reply')">{{ t('copilot.reply') }}</button>
        <button type="button" class="choice" @click="ask('topic')">{{ t('copilot.topic') }}</button>
      </template>
    </div>
    <p v-if="loading && !text" role="status" class="text-sm text-muted">{{ t('copilot.preparing') }}</p>
    <p v-if="text" data-testid="suggestion" class="max-h-28 overflow-auto text-sm wrap-anywhere whitespace-pre-wrap">{{ text }}</p>
    <div v-if="error" class="flex flex-wrap items-center justify-between gap-2">
      <span class="text-sm text-danger" role="alert">{{ t(error) }}</span>
      <button type="button" class="choice" @click="retry">{{ t('copilot.retry') }}</button>
    </div>
    <template v-if="text && !loading">
      <span v-if="combined.length > LIMITS.messageLength" class="text-sm text-muted">{{ t('copilot.tooLong') }}</span>
      <button v-else type="button" class="choice text-accent-soft" @click="emit('insert', combined); cancel()">{{ t('copilot.insert') }}</button>
    </template>
  </aside>
</template>
