<script setup lang="ts">
import { createOpsClient, type OpsState } from '../../src/features/ops/controller'
import OpsSparkline from '../../src/widgets/ops/OpsSparkline.vue'
import { useI18n } from '../../src/shared/i18n/useI18n'

const { locale, t } = useI18n()
useHead({ title: computed(() => `${t('ops.title')} · ${t('app.title')}`), meta: [{ name: 'robots', content: 'noindex' }] })

const state = ref<OpsState>({ status: 'idle', snapshot: null })
// The token exists only in this field while the person types, never in storage, the URL or the state above.
const token = ref('')
const client = createOpsClient({ fetch: (...args) => fetch(...args), onChange: (next) => { state.value = next } })

const snapshot = computed(() => state.value.snapshot)
const busy = computed(() => state.value.status === 'connecting' || state.value.status === 'live')

function connect() {
  const value = token.value.trim()
  if (!value) return
  token.value = ''
  void client.connect(value)
}

// Leaving the page closes the stream at once, and no request follows.
onBeforeUnmount(() => client.disconnect())
onMounted(() => window.addEventListener('pagehide', client.disconnect))
onBeforeUnmount(() => window.removeEventListener('pagehide', client.disconnect))

const number = (value: number, digits = 1) => new Intl.NumberFormat(locale.value, { maximumFractionDigits: digits }).format(value)
function duration(seconds: number) {
  const [unit, value] = seconds >= 3600 ? ['hour', seconds / 3600] as const : seconds >= 60 ? ['minute', seconds / 60] as const : ['second', seconds] as const
  return new Intl.NumberFormat(locale.value, { style: 'unit', unit, unitDisplay: 'narrow', maximumFractionDigits: 1 }).format(value)
}
const time = (ts: number) => new Date(ts).toLocaleTimeString(locale.value)
const percent = (used: number, limit: number) => (limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 0)

const events = computed(() => (snapshot.value?.ai.events ?? []).slice(-20).reverse())
const tokensIn = computed(() => (snapshot.value?.ai.events ?? []).reduce((sum, e) => sum + e.inputTokens, 0))
const tokensOut = computed(() => (snapshot.value?.ai.events ?? []).reduce((sum, e) => sum + e.outputTokens, 0))
const budgets = computed(() => {
  const g = snapshot.value?.health.aiGlobal
  return g ? [
    { key: 'ops.budget.hour' as const, used: g.hourUsed, limit: g.hourLimit },
    { key: 'ops.budget.day' as const, used: g.dayUsed, limit: g.dayLimit },
  ] : []
})
</script>

<template>
  <main class="flex flex-1 flex-col gap-6 py-8" data-testid="ops-page">
    <header class="flex flex-col gap-2">
      <p class="label text-accent">// OPS</p>
      <h1 class="font-display text-3xl uppercase">{{ t('ops.title') }}</h1>
      <p class="max-w-2xl text-sm text-muted">{{ t('ops.lead') }}</p>
    </header>

    <form class="panel flex flex-col gap-3 sm:max-w-xl" autocomplete="off" @submit.prevent="connect">
      <label class="flex flex-col gap-1">
        <span class="label">{{ t('ops.token.label') }}</span>
        <input
          v-model="token"
          type="password"
          name="ops-token"
          autocomplete="new-password"
          data-1p-ignore
          data-lpignore="true"
          spellcheck="false"
          class="w-full rounded-sm border border-line bg-well px-3 py-2 font-mono text-sm"
          data-testid="ops-token"
          :disabled="busy"
        >
      </label>
      <p class="text-xs text-muted">{{ t('ops.token.hint') }}</p>
      <div class="flex gap-2">
        <button type="submit" class="choice px-4 py-2 font-mono text-xs uppercase" data-testid="ops-connect" :disabled="busy || !token.trim()">{{ t('ops.connect') }}</button>
        <button type="button" class="choice px-4 py-2 font-mono text-xs uppercase" data-testid="ops-disconnect" :disabled="state.status === 'idle'" @click="client.disconnect()">{{ t('ops.disconnect') }}</button>
      </div>
      <p
        role="status"
        class="text-sm"
        :class="state.status === 'live' ? 'text-success' : ['unauthorized', 'unavailable', 'busy', 'error'].includes(state.status) ? 'text-danger' : 'text-muted'"
        data-testid="ops-state"
        :data-status="state.status"
      >
        {{ t(`ops.state.${state.status}`) }}
      </p>
    </form>

    <template v-if="snapshot">
      <section class="grid grid-cols-2 gap-3 sm:grid-cols-5" :aria-label="t('ops.health.title')" data-testid="ops-health">
        <div class="panel"><p class="label">{{ t('ops.uptime') }}</p><p class="font-mono text-xl">{{ duration(snapshot.health.uptimeSec) }}</p></div>
        <div class="panel"><p class="label">{{ t('ops.rooms') }}</p><p class="font-mono text-xl">{{ snapshot.health.rooms }}</p></div>
        <div class="panel"><p class="label">{{ t('ops.sockets') }}</p><p class="font-mono text-xl">{{ snapshot.health.sockets }}</p></div>
        <div class="panel"><p class="label">{{ t('ops.heap') }}</p><p class="font-mono text-xl">{{ number(snapshot.health.heapMb) }}</p></div>
        <div class="panel"><p class="label">{{ t('ops.lag') }}</p><p class="font-mono text-xl">{{ number(snapshot.health.eventLoopLagMs) }}</p></div>
      </section>

      <section class="grid gap-4 sm:grid-cols-2">
        <OpsSparkline :label="t('ops.chart.heap')" :values="snapshot.samples.map(s => s.heapMb)" :empty="t('ops.chart.empty')" />
        <OpsSparkline :label="t('ops.chart.lag')" :values="snapshot.samples.map(s => s.lagMs)" :empty="t('ops.chart.empty')" />
      </section>

      <section class="panel flex flex-col gap-4" :aria-label="t('ops.ai.title')" data-testid="ops-ai">
        <h2 class="label text-accent">{{ t('ops.ai.title') }}</h2>
        <dl class="grid grid-cols-2 gap-3 sm:grid-cols-5">
          <div><dt class="label">{{ t('ops.ai.requests') }}</dt><dd class="font-mono text-lg">{{ snapshot.ai.summary.requests }}</dd></div>
          <div><dt class="label">{{ t('ops.ai.errors') }}</dt><dd class="font-mono text-lg">{{ snapshot.ai.summary.errors }}</dd></div>
          <div><dt class="label">{{ t('ops.ai.rejected') }}</dt><dd class="font-mono text-lg">{{ snapshot.ai.summary.rejected }}</dd></div>
          <div><dt class="label">{{ t('ops.ai.p50') }}</dt><dd class="font-mono text-lg">{{ snapshot.ai.summary.p50Ms ?? '–' }}</dd></div>
          <div><dt class="label">{{ t('ops.ai.p95') }}</dt><dd class="font-mono text-lg">{{ snapshot.ai.summary.p95Ms ?? '–' }}</dd></div>
        </dl>
        <p class="text-sm"><span class="label">{{ t('ops.breaker.label') }}:</span> <span class="font-mono" data-testid="ops-breaker">{{ t(`ops.breaker.${snapshot.ai.breaker}`) }}</span></p>
        <p class="text-sm"><span class="label">{{ t('ops.ai.tokens') }}:</span> <span class="font-mono">{{ tokensIn }} / {{ tokensOut }}</span></p>
        <div class="flex flex-col gap-2">
          <h3 class="label">{{ t('ops.budget.title') }}</h3>
          <div v-for="budget in budgets" :key="budget.key" class="flex items-center gap-3 text-sm">
            <span class="w-24 shrink-0">{{ t(budget.key) }}</span>
            <div class="h-2 flex-1 rounded-sm bg-well" role="progressbar" :aria-valuenow="budget.used" aria-valuemin="0" :aria-valuemax="budget.limit">
              <div class="h-2 rounded-sm bg-accent" :style="{ width: `${percent(budget.used, budget.limit)}%` }" />
            </div>
            <span class="w-24 shrink-0 text-right font-mono">{{ budget.used }} / {{ budget.limit }}</span>
          </div>
        </div>
      </section>

      <section :aria-label="t('ops.traces.title')" data-testid="ops-traces">
        <h2 class="label mb-2 text-accent">{{ t('ops.traces.title') }}</h2>
        <p v-if="!events.length" class="text-sm text-muted">{{ t('ops.empty') }}</p>
        <div v-else class="overflow-x-auto">
          <table class="w-full text-left text-sm">
            <thead>
              <tr class="text-muted">
                <th scope="col" class="py-1 pr-3">{{ t('ops.col.time') }}</th><th scope="col" class="pr-3">{{ t('ops.col.trace') }}</th>
                <th scope="col" class="pr-3">{{ t('ops.col.op') }}</th><th scope="col" class="pr-3">{{ t('ops.col.outcome') }}</th>
                <th scope="col" class="pr-3 text-right">{{ t('ops.col.latency') }}</th><th scope="col" class="pr-3 text-right">{{ t('ops.col.tokens') }}</th>
                <th scope="col">{{ t('ops.col.room') }}</th>
              </tr>
            </thead>
            <tbody class="font-mono">
              <tr v-for="e in events" :key="e.traceId" class="border-t border-line">
                <td class="py-1 pr-3">{{ time(e.ts) }}</td><td class="pr-3">{{ e.traceId.slice(0, 8) }}</td>
                <td class="pr-3">{{ t(`ops.op.${e.op}`) }}</td><td class="pr-3">{{ t(`ops.outcome.${e.outcome}`) }}</td>
                <td class="pr-3 text-right">{{ e.latencyMs }}</td><td class="pr-3 text-right">{{ e.inputTokens }} / {{ e.outputTokens }}</td>
                <td>{{ e.roomHash }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section :aria-label="t('ops.rooms.title')" data-testid="ops-rooms">
        <h2 class="label mb-2 text-accent">{{ t('ops.rooms.title') }}</h2>
        <p v-if="!snapshot.rooms.length" class="text-sm text-muted">{{ t('ops.empty') }}</p>
        <div v-else class="overflow-x-auto">
          <table class="w-full text-left text-sm">
            <thead>
              <tr class="text-muted">
                <th scope="col" class="py-1 pr-3">{{ t('ops.col.room') }}</th><th scope="col" class="pr-3 text-right">{{ t('ops.col.messages') }}</th>
                <th scope="col" class="pr-3 text-right">{{ t('ops.col.participants') }}</th><th scope="col" class="text-right">{{ t('ops.col.ttl') }}</th>
              </tr>
            </thead>
            <tbody class="font-mono">
              <tr v-for="room in snapshot.rooms" :key="room.roomHash" class="border-t border-line">
                <td class="py-1 pr-3">{{ room.roomHash }}</td>
                <td class="pr-3 text-right" :class="room.messages >= room.maxMessages ? 'text-danger' : ''">{{ room.messages }} / {{ room.maxMessages }}</td>
                <td class="pr-3 text-right">{{ room.participants }}</td><td class="text-right">{{ duration(room.ttlSec) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </template>
  </main>
</template>
