<script setup lang="ts">
import { useI18n } from '../../shared/i18n/useI18n'

const props = defineProps<{ roomId: string }>()
const { t } = useI18n()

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
    <p class="label">{{ t('invite.label') }}</p>
    <p class="field font-mono break-all select-all" data-testid="invite-link">{{ link }}</p>
    <button type="button" class="choice" @click="copy">{{ t('invite.copy') }}</button>
    <p v-if="copied" role="status" class="text-sm text-muted">
      {{ t(copied === 'yes' ? 'invite.copied' : 'invite.failed') }}
    </p>
  </div>
</template>
