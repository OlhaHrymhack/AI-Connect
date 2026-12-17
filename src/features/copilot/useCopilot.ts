import type { RoomAccess } from '../../../shared/contracts/rest'
import { readEvents } from './stream'

type Mode = 'reply' | 'topic'

export function useCopilot(access: RoomAccess) {
  const text = ref('')
  const error = ref('')
  const loading = ref(false)
  let current: AbortController | undefined
  let last: Mode = 'topic'

  function cancel() {
    current?.abort()
    current = undefined
    loading.value = false
    text.value = ''
    error.value = ''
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
      const messages: Record<string, string> = {
        403: 'Потрібна згода на AI.',
        409: 'Попередній запит ще завершується.',
        429: 'Вичерпано ліміт AI-запитів.',
        503: 'Сервіс AI не налаштовано.',
        timeout: 'Час очікування вичерпано.',
      }
      error.value = messages[e instanceof Error ? e.message : ''] ?? 'Не вдалося отримати підказку.'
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
