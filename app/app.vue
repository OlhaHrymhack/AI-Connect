<script setup lang="ts">
useHead({
  title: 'AI Connect',
  htmlAttrs: { lang: 'uk' },
  link: [{ rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' }],
})
</script>

<template>
  <div class="mx-auto flex min-h-dvh w-full max-w-7xl flex-col px-4 sm:px-6">
    <header class="flex items-center justify-between border-b border-line py-4">
      <NuxtLink to="/" class="flex items-center gap-2 font-display text-lg uppercase leading-none" aria-label="AI Connect, home">
        <svg viewBox="0 0 32 16" class="h-4 w-8 text-accent" fill="none" aria-hidden="true">
          <path d="M11 8h10" stroke="currentColor" stroke-width="2" />
          <circle cx="8" cy="8" r="4.5" stroke="currentColor" stroke-width="2" />
          <circle cx="24" cy="8" r="4.5" fill="currentColor" />
        </svg>
        <span>AI Connect</span>
      </NuxtLink>
      <span class="label">// MVP</span>
    </header>
    <NuxtPage />
  </div>
</template>
