import type { RoomAccess } from '../../../shared/contracts/rest'
import type { MessageKey } from '../../shared/i18n/messages'
import { readEvents } from './stream'

type Mode = 'reply' | 'topic'

export function useCopilot(access: RoomAccess) {
  const text = ref('')
  const error = ref<MessageKey | null>(null)
  const loading = ref(false)
  let current: AbortController | undefined
  let last: Mode = 'topic'

  function cancel() {
    current?.abort()
    current = undefined
    loading.value = false
    text.value = ''
    error.value = null
  }

  async function ask(mode: Mode) {
    if (loading.value) return
    last = mode
    cancel()
    const request = new AbortController()
    current = request
    loading.value = true
    try {
      const response = await fetch('/api/ai/assistant', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${access.token}` },
        body: JSON.stringify({ roomId: access.roomId, mode }),
        signal: request.signal,
      })
      if (!response.ok || !response.body) throw new Error(String(response.status))
      await readEvents(response.body, (piece) => {
        if (current === request) text.value += piece
      })
    }
    catch (e) {
      if (current !== request) return
      text.value = ''
      const messages: Record<string, MessageKey> = {
        403: 'copilot.consentRequired',
        409: 'copilot.busy',
        429: 'copilot.rateLimited',
        503: 'copilot.unavailable',
        timeout: 'copilot.timeout',
      }
      error.value = messages[e instanceof Error ? e.message : ''] ?? 'copilot.failed'
    }
    finally {
      if (current === request) {
        loading.value = false
        current = undefined
      }
    }
  }

  onBeforeUnmount(cancel)
  return { text, loading, error, cancel, ask, retry: () => ask(last) }
}
