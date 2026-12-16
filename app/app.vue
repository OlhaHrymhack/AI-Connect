<script setup lang="ts">
useHead({ title: 'AI Connect', htmlAttrs: { lang: 'uk' } })
</script>

<template>
  <div class="mx-auto flex min-h-dvh w-full max-w-7xl flex-col px-4 sm:px-6">
    <header class="flex items-center justify-between border-b border-line py-4">
      <span class="label">AI CONNECT // MVP</span>
      <NuxtLink to="/" class="font-display uppercase leading-none" aria-label="Code Street, home">
        <span class="block"><span class="text-accent">\</span>CODE</span>
        <span class="block"><span class="text-accent">\</span>STREET</span>
      </NuxtLink>
    </header>
    <NuxtPage />
  </div>
</template>
