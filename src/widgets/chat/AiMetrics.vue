<script setup lang="ts">
import type { Metrics } from '../../../shared/contracts/ws'
import { useI18n } from '../../shared/i18n/useI18n'

defineProps<{ metrics: Metrics }>()
const { t } = useI18n()
const duration = (ms: number | null) => ms == null ? 'N/A' : t('metrics.ms', { n: ms })
</script>

<template>
  <details class="min-w-0 rounded border border-white/15 p-4 text-sm text-muted" data-testid="metrics">
    <summary class="label cursor-pointer">{{ t('metrics.title') }}</summary>
    <div class="mt-3 grid gap-2 tabular-nums sm:grid-cols-2 lg:grid-cols-3">
      <span>{{ t('metrics.requests', { n: metrics.requests }) }}</span>
      <span>{{ t('metrics.errors', { n: metrics.errors }) }}</span>
      <span>{{ t('metrics.cancelled', { n: metrics.cancelled }) }}</span>
      <span>{{ t('metrics.latency', { value: duration(metrics.latencyMs) }) }}</span>
      <span>{{ t('metrics.ttft', { value: duration(metrics.ttftMs) }) }}</span>
      <span>{{ t('metrics.input', { value: metrics.requests > metrics.missing ? metrics.inputTokens : 'N/A' }) }}</span>
      <span>{{ t('metrics.output', { value: metrics.requests > metrics.missing ? metrics.outputTokens : 'N/A' }) }}</span>
      <span>{{ t('metrics.cost', { value: metrics.costUsd == null ? 'N/A' : '$' + metrics.costUsd.toFixed(6) }) }}</span>
    </div>
    <p v-if="metrics.missing" class="mt-2">{{ t('metrics.missing', { n: metrics.missing }) }}</p>
  </details>
</template>
