<script setup lang="ts">
// A line chart in plain SVG, drawn from numbers only. No library, no HTML from data.
const props = defineProps<{ values: number[], label: string, empty: string }>()

const W = 320
const H = 64
const PAD = 4

const geometry = computed(() => {
  const values = props.values
  if (values.length < 2) return null
  const low = Math.min(...values)
  const high = Math.max(...values)
  const span = high - low || 1
  const points = values.map((value, i) => {
    const x = PAD + (i / (values.length - 1)) * (W - 2 * PAD)
    const y = H - PAD - ((value - low) / span) * (H - 2 * PAD)
    return `${x.toFixed(1)},${y.toFixed(1)}`
  }).join(' ')
  return { points, low, high, last: values[values.length - 1]! }
})
const fmt = (n: number) => (Math.round(n * 10) / 10).toString()
</script>

<template>
  <figure class="min-w-0">
    <figcaption class="label">{{ label }}</figcaption>
    <svg v-if="geometry" :viewBox="`0 0 ${W} ${H}`" class="mt-1 h-16 w-full text-accent" role="img" :aria-label="`${label}: ${fmt(geometry.last)}`" preserveAspectRatio="none">
      <polyline :points="geometry.points" fill="none" stroke="currentColor" stroke-width="1.5" vector-effect="non-scaling-stroke" />
    </svg>
    <p v-else class="mt-1 text-sm text-muted">{{ empty }}</p>
    <p v-if="geometry" class="font-mono text-xs text-muted">{{ fmt(geometry.low) }} … {{ fmt(geometry.high) }}</p>
  </figure>
</template>
