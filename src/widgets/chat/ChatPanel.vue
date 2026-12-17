<script setup lang="ts">
import CopilotPanel from './CopilotPanel.vue'
import MessageText from './MessageText.vue'
import type { RoomAccess } from '../../../shared/contracts/rest'
import { LIMITS } from '../../../shared/contracts/limits'
import type { RoomState } from '../../entities/room/model'
import { useI18n } from '../../shared/i18n/useI18n'

const props = defineProps<{ state: RoomState, online: boolean, access: RoomAccess, listening?: boolean }>()
const emit = defineEmits<{ send: [text: string] }>()
const { locale, t } = useI18n()

const hasRecipient = computed(() => props.state.participants.some(p => p.id !== props.state.selfId && p.online))
const consent = computed(() => props.state.participants.find(p => p.id === props.state.selfId)?.consentToAi)
const hasContext = computed(() => props.state.messages.some(m => m.aiAllowed))
const draft = ref('')
const list = useTemplateRef<HTMLElement>('list')
const name = (id: string) => props.state.participants.find(p => p.id === id)?.name ?? '—'
const time = (at: number) => new Date(at).toLocaleTimeString(locale.value, { hour: '2-digit', minute: '2-digit' })

// The history is capped, so its length stops changing: watch the newest entry instead.
watch(() => `${props.state.messages.at(-1)?.id}:${props.state.pending.length}:${props.listening}`, async () => {
  await nextTick()
  list.value?.scrollTo({ top: list.value.scrollHeight })
})

function submit() {
  if (!props.online || !draft.value.trim()) return
  emit('send', draft.value)
  draft.value = ''
}
</script>

<template>
  <section class="panel flex h-[70dvh] min-h-96 min-w-0 flex-col gap-3" :aria-label="t('chat.aria')">

    <p class="label text-accent">// CHAT</p>
    <ol ref="list" class="flex flex-1 flex-col gap-3 overflow-y-auto" aria-live="polite">
      <li v-if="!state.messages.length && !state.pending.length" class="text-sm text-muted">{{ t('chat.empty') }}</li>
      <li
        v-for="message in state.messages"
        :key="message.id"
        data-testid="message"
        class="max-w-[85%] rounded-sm border border-line px-3 py-2"
        :class="message.senderId === state.selfId ? 'self-end bg-accent-deep' : 'self-start bg-well'"
      >
        <p class="label wrap-anywhere">
          {{ message.senderId === state.selfId ? t('chat.you') : name(message.senderId) }} · {{ time(message.sentAt) }}
          <svg
            v-if="message.voice"
            viewBox="0 0 24 24"
            class="ml-1 inline size-3.5 align-text-bottom"
            stroke="currentColor"
            stroke-width="1.8"
            stroke-linecap="round"
            stroke-linejoin="round"
            fill="none"
            role="img"
            data-testid="voice-mark"
            :aria-label="t('voice.mark')"
          >
            <title>{{ t('voice.mark') }}</title>
            <path d="M9 5a3 3 0 0 1 6 0v6a3 3 0 0 1-6 0zM5 10v1a7 7 0 0 0 14 0v-1M12 18v4M9 22h6" />
          </svg>
        </p>
        <MessageText :message="message" :access="access" :online="online" :has-recipient="hasRecipient" />
      </li>
      <li
        v-for="item in state.pending"
        :key="item.clientMessageId"
        class="max-w-[85%] self-end rounded-sm border border-dashed border-line px-3 py-2 opacity-60"
      >
        <p class="label">{{ t('chat.sending') }}</p>
        <p class="wrap-anywhere whitespace-pre-wrap">{{ item.text }}</p>
      </li>
      <li v-if="listening" class="voice-chat-live max-w-[85%] self-end px-3 py-2 text-sm" data-testid="chat-voice-live">
        <span class="voice-bars" aria-hidden="true"><i /><i /><i /><i /></span>
        <span>{{ t('voice.chatListening') }}</span>
      </li>
    </ol>
    <p v-if="state.notice" role="status" class="text-sm text-danger">{{ t(state.notice === 'RATE_LIMITED' ? 'chat.notice.RATE_LIMITED' : 'chat.notice.INVALID') }}</p>
    <CopilotPanel
      v-if="online && consent"
      :access="access"
      :has-context="hasContext"
      :draft="draft"
      @insert="draft = $event"
    />
    <form class="flex gap-2" @submit.prevent="submit">
      <input
        v-model="draft"
        class="field min-w-0 flex-1"
        :aria-label="t('chat.input')"
        autocomplete="off"
        :placeholder="t('chat.placeholder')"
        :maxlength="LIMITS.messageLength"
      >
      <button type="submit" class="cta w-auto" :disabled="!online || !draft.trim()">{{ t('chat.send') }}</button>
    </form>
  </section>
</template>
