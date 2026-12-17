<script setup lang="ts">
const props = defineProps<{ roomId: string }>()

const link = ref('')
const copied = ref<'yes' | 'no' | null>(null)
onMounted(() => { link.value = `${location.origin}/room/${encodeURIComponent(props.roomId)}` })

async function copy() {
  try {
    await navigator.clipboard.writeText(link.value)
    copied.value = 'yes'
  }
  catch {
    copied.value = 'no'
  }
}
</script>

<template>
  <div class="flex flex-col gap-2">
    <p class="label">Invitation link</p>
    <p class="field font-mono break-all select-all" data-testid="invite-link">{{ link }}</p>
    <button type="button" class="choice" @click="copy">Copy invite</button>
    <p v-if="copied" role="status" class="text-sm text-muted">
      {{ copied === 'yes' ? 'Посилання скопійовано.' : 'Не вдалося скопіювати: виділіть посилання вручну.' }}
    </p>
  </div>
</template>
