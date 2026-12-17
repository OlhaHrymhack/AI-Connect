<script setup lang="ts">
import { LOCALES } from '../src/shared/i18n/messages'
import { useI18n } from '../src/shared/i18n/useI18n'

const { locale, setLocale, restore, t } = useI18n()
// A stored choice is applied after hydration so the first render matches the server HTML.
onMounted(restore)

useHead({
  title: computed(() => t('app.title')),
  htmlAttrs: { lang: computed(() => locale.value) },
  link: [{ rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' }],
})
</script>

<template>
  <div class="mx-auto flex min-h-dvh w-full max-w-7xl flex-col px-4 sm:px-6">
    <header class="flex items-center justify-between border-b border-line py-4">
      <NuxtLink to="/" class="flex items-center gap-2 font-display text-lg uppercase leading-none" :aria-label="t('app.home')">
        <svg viewBox="0 0 32 16" class="h-4 w-8 text-accent" fill="none" aria-hidden="true">
          <path d="M11 8h10" stroke="currentColor" stroke-width="2" />
          <circle cx="8" cy="8" r="4.5" stroke="currentColor" stroke-width="2" />
          <circle cx="24" cy="8" r="4.5" fill="currentColor" />
        </svg>
        <span>AI Connect</span>
      </NuxtLink>
      <div class="flex items-center gap-4">
        <div class="flex gap-1" role="group" :aria-label="t('lang.label')">
          <button
            v-for="option in LOCALES"
            :key="option"
            type="button"
            class="choice min-w-10 px-2 py-1 font-mono text-xs uppercase"
            :data-testid="`locale-${option}`"
            :aria-pressed="locale === option"
            @click="setLocale(option)"
          >
            {{ t(option === 'uk' ? 'lang.uk' : 'lang.en') }}
          </button>
        </div>
        <span class="label">// MVP</span>
      </div>
    </header>
    <NuxtPage />
  </div>
</template>
