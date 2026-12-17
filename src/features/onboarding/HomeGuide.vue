<script setup lang="ts">
import { useI18n } from '../../shared/i18n/useI18n'
import { createGuide, steps } from './model'

const { t } = useI18n()
const { step, restore, dismiss, advance } = createGuide(useState('guide-seen', () => false))
const current = computed(() => steps[step.value - 1])
const replay = ref<HTMLButtonElement>()
const next = ref<HTMLButtonElement>()

onMounted(restore)

async function act(action: () => void) {
  action()
  await nextTick()
  if (step.value) next.value?.focus()
  else replay.value?.focus()
}
</script>

<template>
  <section v-if="current" class="rounded-md border border-line bg-panel p-4" aria-labelledby="guide-title" data-testid="guide">
    <div aria-live="polite" aria-atomic="true">
      <div class="mb-3 flex items-center gap-4">
        <span class="label text-accent-soft">{{ t('guide.progress', { step, count: steps.length }) }}</span>
        <div class="flex flex-1 gap-1" aria-hidden="true">
          <span v-for="n in steps.length" :key="n" class="h-1 flex-1 rounded-full" :class="n <= step ? 'bg-accent' : 'bg-line'" />
        </div>
      </div>
      <h2 id="guide-title" class="font-display text-lg">{{ t(`guide.${current}.title`) }}</h2>
      <p class="mt-1 text-sm leading-relaxed text-muted">{{ t(`guide.${current}.text`) }}</p>
    </div>
    <div class="mt-4 flex flex-wrap items-center justify-between gap-2">
      <button type="button" class="choice" @click="act(dismiss)">{{ t('guide.skip') }}</button>
      <button ref="next" type="button" class="cta w-auto py-2.5" @click="act(advance)">
        {{ t(step === steps.length ? 'guide.done' : 'guide.next') }}
      </button>
    </div>
  </section>
  <button v-else ref="replay" type="button" class="choice self-start text-accent-soft" @click="act(advance)">
    {{ t('guide.replay') }}
  </button>
</template>
