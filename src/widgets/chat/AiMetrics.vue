<script setup lang="ts">
import type { Metrics } from '../../../shared/contracts/ws'

defineProps<{ metrics: Metrics }>()
const duration = (ms: number | null) => ms == null ? 'N/A' : ms + ' мс'
</script>

<template>
  <details class="min-w-0 rounded border border-white/15 p-4 text-sm text-muted" data-testid="metrics">
    <summary class="label cursor-pointer">AI · Метрики кімнати</summary>
    <div class="mt-3 grid gap-2 tabular-nums sm:grid-cols-2 lg:grid-cols-3">
      <span>Запити {{ metrics.requests }}</span>
      <span>Помилки {{ metrics.errors }}</span>
      <span>Скасовано {{ metrics.cancelled }}</span>
      <span>Затримка {{ duration(metrics.latencyMs) }} у середньому</span>
      <span>Середній час до першого токена · TTFT {{ duration(metrics.ttftMs) }}</span>
      <span>Вхідні токени {{ metrics.requests > metrics.missing ? metrics.inputTokens : 'N/A' }}</span>
      <span>Вихідні токени {{ metrics.requests > metrics.missing ? metrics.outputTokens : 'N/A' }}</span>
      <span>Вартість {{ metrics.costUsd == null ? 'N/A' : '$' + metrics.costUsd.toFixed(6) }}</span>
    </div>
    <p v-if="metrics.missing" class="mt-2">Показано лише відомі токени. Запитів без даних про токени — {{ metrics.missing }}.</p>
  </details>
</template>
