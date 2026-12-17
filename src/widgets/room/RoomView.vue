<script setup lang="ts">
import { useRoomStore } from '../../entities/room/store'
import { usePlayback } from '../../features/call/usePlayback'
import { useWebRtc } from '../../features/call/useWebRtc'
import { useRoomSocket } from '../../features/messaging/useRoomSocket'
import { useVoice } from '../../features/voice/useVoice'
import { useI18n } from '../../shared/i18n/useI18n'
import AiMetrics from '../chat/AiMetrics.vue'
import ChatPanel from '../chat/ChatPanel.vue'
import InvitePanel from './InvitePanel.vue'
import type { RoomAccess } from '../../../shared/contracts/rest'

const props = defineProps<{ access: RoomAccess }>()
const emit = defineEmits<{ rejoin: [] }>()

const store = useRoomStore()
const { t } = useI18n()
const call = useWebRtc(useRoute().query.relay === '1')
const { local, remote, state: videoState, enabled, available, unavailable, toggle } = call
const player = useTemplateRef<HTMLVideoElement>('player')
const { blocked, play } = usePlayback(player, remote)
const videoLabels = { waiting: 'room.videoWaiting', connecting: 'room.videoConnecting', connected: 'room.videoConnected', failed: 'room.videoFailedState' } as const
const { phase, status, send, setConsent, retry, ended, end } = useRoomSocket(props.access, call)

const self = computed(() => store.state.participants.find(p => p.id === store.state.selfId))
const peer = computed(() => store.state.participants.find(p => p.id !== store.state.selfId))
const online = computed(() => phase.value === 'online')
const voice = useVoice({ language: () => self.value?.language, micOn: () => enabled.value.audio, send })
const voiceLanguage = computed(() => t(self.value?.language === 'en' ? 'entry.langEn' : 'entry.langUk'))
const consentBlock = useTemplateRef<HTMLElement>('consentBlock')
const acceptButton = useTemplateRef<HTMLButtonElement>('acceptButton')
// The consent appears under the button: bring it into view and put the main answer under the keyboard focus.
watch(() => voice.asking.value, async (asking) => {
  if (!asking) return
  await nextTick()
  consentBlock.value?.scrollIntoView?.({ block: 'nearest' })
  acceptButton.value?.focus()
})

// The box shows what the server confirmed, not what was clicked: a lost revocation must not look done.
function toggleConsent(box: HTMLInputElement) {
  const wanted = box.checked
  box.checked = self.value?.consentToAi ?? false
  setConsent(wanted)
}

const labels = { waiting: 'room.waiting', connected: 'room.connected', disconnected: 'room.disconnected', error: 'room.error' } as const
const reasons = { expired: 'room.expired', unauthorized: 'room.unauthorized', replaced: 'room.replaced' } as const
</script>

<template>
  <main class="grid flex-1 content-start gap-4 py-6 lg:grid-cols-12">
    <section class="panel flex min-w-0 flex-col gap-4 lg:col-span-5">
      <div class="flex flex-col gap-1" role="status">
        <p class="label">{{ t('room.label', { id: access.roomId }) }}</p>
        <p
          class="font-display text-xl uppercase"
          :class="{ 'text-success': status === 'connected', 'text-danger': status === 'error' || status === 'disconnected' }"
          data-testid="status"
          :data-status="status"
        >
          {{ ended ? t('room.ended') : t(labels[status]) }}
        </p>
        <p v-if="peer" class="wrap-anywhere text-sm text-muted">{{ peer.name }} · {{ peer.language.toUpperCase() }}</p>
        <p v-if="!ended && !online && status !== 'error'" class="text-sm text-muted">
          {{ phase === 'offline' ? t('room.exhausted') : t('room.connectingServer') }}
        </p>
      </div>

      <button v-if="ended" type="button" class="cta" @click="retry">{{ t('room.back') }}</button>
      <button v-else-if="phase === 'offline'" type="button" class="cta" @click="retry">{{ t('common.reconnect') }}</button>

      <div v-if="status === 'error'" class="flex flex-col gap-3" role="alert">
        <p>{{ phase in reasons ? t(reasons[phase as keyof typeof reasons]) : '' }}</p>
        <template v-if="phase === 'unauthorized'">
          <!-- The server also answers 4001 to a too slow first message, so keep the token unless asked. -->
          <button type="button" class="choice" @click="retry">{{ t('room.tryAgain') }}</button>
          <button type="button" class="choice" @click="emit('rejoin')">{{ t('room.rejoin') }}</button>
        </template>
        <NuxtLink to="/" class="cta text-center">{{ t('gate.newRoom') }}</NuxtLink>
      </div>

      <template v-else-if="!ended">
        <div class="flex flex-wrap justify-between gap-2 border-t border-line pt-3 font-mono text-xs uppercase" role="status">
          <span :class="online ? 'text-success' : 'text-muted'">{{ t(online ? 'room.chatOnline' : 'room.chatOffline') }}</span>
          <span data-testid="video-status" :data-state="videoState" :class="{ 'text-danger': videoState === 'failed' }">
            {{ t('room.video', { state: t(videoLabels[videoState]) }) }}
          </span>
        </div>
        <p v-if="unavailable" class="text-sm text-accent-soft" role="status">
          {{ t('room.noMedia') }}
        </p>
        <div v-if="videoState === 'failed'" class="flex flex-col gap-2" role="alert">
          <p class="text-sm">{{ t('room.videoFailed') }}</p>
          <button type="button" class="choice" @click="retry">{{ t('room.videoRetry') }}</button>
        </div>
        <div v-if="local || remote" class="relative aspect-video overflow-hidden rounded-sm border border-line bg-black">
          <video
            v-if="remote"
            ref="player"
            data-testid="remote-video"
            :aria-label="t('room.remoteVideo')"
            class="absolute inset-0 size-full object-contain"
            :srcObject="remote"
            playsinline
            @playing="blocked = false"
          />
          <video
            v-if="local"
            data-testid="local-video"
            :aria-label="t('room.localVideo')"
            class="absolute -scale-x-100 object-cover"
            :class="remote ? 'right-2 bottom-2 aspect-video w-1/3 rounded-sm border border-line' : 'inset-0 size-full'"
            :srcObject="local"
            muted
            autoplay
            playsinline
          />
        </div>
        <button v-if="blocked" type="button" class="cta" @click="play">{{ t('room.playSound') }}</button>
        <div class="flex flex-wrap items-center gap-2" role="group" :aria-label="t('room.controls')">
          <button
            v-for="kind in (['audio', 'video'] as const)"
            :key="kind"
            type="button"
            class="choice flex size-11 items-center justify-center disabled:cursor-not-allowed disabled:opacity-40"
            :aria-label="t(kind === 'audio' ? 'room.microphone' : 'room.camera')"
            :title="t(kind === 'audio' ? 'room.microphone' : 'room.camera') + ' ' + t(enabled[kind] ? 'room.mediaOn' : 'room.mediaOff')"
            :aria-pressed="enabled[kind]"
            :disabled="!available[kind]"
            @click="toggle(kind)"
          >
            <svg viewBox="0 0 24 24" class="size-5 shrink-0" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" fill="none" aria-hidden="true">
              <path v-if="kind === 'audio'" d="M9 5a3 3 0 0 1 6 0v6a3 3 0 0 1-6 0zM5 10v1a7 7 0 0 0 14 0v-1M12 18v4M9 22h6" />
              <path v-else d="M4 5h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2ZM16 10l6-4v12l-6-4" />
              <path v-if="!enabled[kind]" d="M2 2l20 20" class="text-danger" stroke-width="2.5" />
            </svg>
          </button>
          <button type="button" class="ml-auto flex min-h-11 cursor-pointer items-center gap-2 rounded-sm bg-danger px-3 font-mono text-xs uppercase text-canvas hover:brightness-110" @click="end">
            <svg viewBox="0 0 24 24" class="size-5" fill="currentColor" aria-hidden="true">
              <path d="M1 13Q12 2 23 13v2l-4 3-4-4 1-2q-4-2-8 0l1 2-4 4-4-3z" />
            </svg>
            {{ t('room.endCall') }}
          </button>
        </div>
        <div class="voice-card flex flex-col gap-3 p-4" :data-on="voice.listening.value" data-testid="voice">
          <div class="flex items-center gap-3">
            <span class="voice-orb" :data-on="voice.listening.value" aria-hidden="true">
              <svg viewBox="0 0 24 24" class="size-5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" fill="none">
                <path d="M9 5a3 3 0 0 1 6 0v6a3 3 0 0 1-6 0zM5 10v1a7 7 0 0 0 14 0v-1M12 18v4M9 22h6" />
              </svg>
            </span>
            <div class="min-w-0 flex-1">
              <p class="font-mono text-sm uppercase text-ink">{{ t('voice.button') }}</p>
              <p class="flex items-center gap-2 font-mono text-xs uppercase" :class="voice.listening.value ? 'text-accent-soft' : 'text-muted'">
                <span v-if="voice.listening.value" class="voice-live" data-testid="voice-live" aria-hidden="true">
                  <span class="voice-dot" />
                  <span class="voice-bars"><i /><i /><i /><i /></span>
                </span>
                {{ t(voice.listening.value ? 'voice.on' : 'voice.off') }}
              </p>
            </div>
            <button
              type="button"
              class="voice-switch"
              data-testid="voice-toggle"
              :aria-label="t('voice.button')"
              :aria-pressed="voice.listening.value"
              :disabled="!voice.supported.value || !enabled.audio || !online"
              @click="voice.toggle()"
            >
              <span class="voice-knob" />
            </button>
          </div>
          <p v-if="voice.supported.value" class="text-xs text-muted" data-testid="voice-language">{{ t('voice.language', { lang: voiceLanguage }) }}</p>
          <div v-if="voice.supported.value && enabled.audio" class="voice-rules flex flex-col gap-1 text-sm text-muted" data-testid="voice-rules">
            <p class="font-mono text-xs uppercase text-ink">{{ t('voice.rulesTitle') }}</p>
            <p><strong class="text-ink">{{ t('voice.rule1Title') }}</strong> {{ t('voice.rule1Text') }}</p>
            <p><strong class="voice-rule-key">{{ t('voice.rule2Title') }}</strong> {{ t('voice.rule2Text') }}</p>
            <p><strong class="text-ink">{{ t('voice.rule3Title') }}</strong> {{ t('voice.rule3Text') }}</p>
          </div>
          <p v-if="!voice.supported.value" class="text-sm text-muted" data-testid="voice-note">{{ t('voice.unsupported') }}</p>
          <p v-else-if="!enabled.audio && !voice.listening.value" class="text-sm text-muted" data-testid="voice-note">{{ t('voice.needMic') }}</p>
          <p v-if="voice.error.value" class="text-sm text-danger" role="alert" data-testid="voice-error">{{ t(`voice.error.${voice.error.value}`) }}</p>
          <p v-if="voice.supported.value && enabled.audio && !voice.consented.value && !voice.asking.value" class="text-sm text-muted" data-testid="voice-hint">{{ t('voice.hint') }}</p>
          <div
            v-if="voice.asking.value"
            ref="consentBlock"
            class="flex flex-col gap-3 rounded-sm border border-accent bg-well p-4 text-sm"
            role="dialog"
            aria-modal="false"
            :aria-label="t('voice.consentTitle')"
            data-testid="voice-consent"
            @keydown.esc="voice.decline()"
          >
            <strong class="font-mono uppercase text-accent-soft">{{ t('voice.consentTitle') }}</strong>
            <p class="text-ink">{{ t('voice.consentBody') }}</p>
            <ul class="flex list-disc flex-col gap-1.5 pl-5 text-muted">
              <li>{{ t('voice.consentPoint1') }}</li>
              <li>{{ t('voice.consentPoint2') }}</li>
              <li>{{ t('voice.consentPoint3') }}</li>
            </ul>
            <div class="flex flex-wrap gap-2">
              <button ref="acceptButton" type="button" class="cta w-auto" data-testid="voice-accept" @click="voice.accept()">{{ t('voice.consentAccept') }}</button>
              <button type="button" class="choice min-h-11 px-3" data-testid="voice-decline" @click="voice.decline()">{{ t('voice.consentDecline') }}</button>
            </div>
          </div>
          <button v-if="voice.consented.value" type="button" class="self-start text-sm text-muted underline" data-testid="voice-revoke" @click="voice.revoke()">{{ t('voice.revoke') }}</button>
        </div>
        <InvitePanel :room-id="access.roomId" />
        <label class="flex items-start gap-2 text-sm text-muted">
          <input
            type="checkbox"
            class="mt-1 size-4 accent-accent"
            :checked="self?.consentToAi ?? false"
            :disabled="!online"
            @change="toggleConsent($event.target as HTMLInputElement)"
          >
          <span>{{ t('room.consent') }} {{ t('room.consentState') }}: <strong>{{ t(self?.consentToAi ? 'room.on' : 'room.off') }}</strong></span>
        </label>
      </template>
    </section>

    <ChatPanel :access="access" class="lg:col-span-7" :state="store.state" :online="online" :listening="voice.listening.value" @send="send" />
    <AiMetrics v-if="store.state.metrics" :metrics="store.state.metrics" class="lg:col-span-full" />
  </main>
</template>
