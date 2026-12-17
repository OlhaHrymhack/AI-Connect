import { ref } from 'vue'

const key = 'ai-connect:onboarding-v1'
export const steps = ['start', 'call', 'ai'] as const

export function createGuide(seen: { value: boolean }, storage: () => Pick<Storage, 'getItem' | 'setItem'> = () => localStorage) {
  const step = ref(0)

  function restore() {
    if (seen.value) return
    try {
      seen.value = storage().getItem(key) === '1'
    }
    catch { /* Storage may be blocked in this browser. */ }
    if (!seen.value) step.value = 1
  }

  function dismiss() {
    step.value = 0
    seen.value = true
    try {
      storage().setItem(key, '1')
    }
    catch { /* The tab keeps its own flag across page navigation. */ }
  }

  function advance() {
    if (step.value === steps.length) dismiss()
    else step.value++
  }

  return { step, restore, dismiss, advance }
}
