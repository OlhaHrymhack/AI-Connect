import { createVoiceController } from './controller'
import type { RecognitionLike, VoiceError } from './controller'

const CONSENT_KEY = 'ai-connect:voice-consent'

type RecognitionConstructor = new () => RecognitionLike

function recognitionApi(): RecognitionConstructor | undefined {
  const scope = window as unknown as { SpeechRecognition?: RecognitionConstructor, webkitSpeechRecognition?: RecognitionConstructor }
  return scope.SpeechRecognition ?? scope.webkitSpeechRecognition
}

function storedConsent() {
  try { return localStorage.getItem(CONSENT_KEY) === '1' }
  catch { return false }
}

/**
 * Voice to chat (ADR-015). Speech is recognised by the browser, so this only exists in a browser
 * that offers SpeechRecognition. The consent is asked before the first start and can be withdrawn.
 */
export function useVoice(options: {
  language: () => 'uk' | 'en' | undefined
  micOn: () => boolean
  send: (text: string, voice: boolean) => void
}) {
  const supported = ref(false)
  const listening = ref(false)
  const error = ref<VoiceError | null>(null)
  const consented = ref(false)
  const asking = ref(false)
  let controller: ReturnType<typeof createVoiceController> | undefined

  function stop() { controller?.stop() }

  onMounted(() => {
    const Api = recognitionApi()
    supported.value = Boolean(Api)
    consented.value = storedConsent()
    if (!Api) return
    controller = createVoiceController({
      create: () => new Api(),
      language: () => options.language() === 'en' ? 'en-US' : 'uk-UA',
      onPhrase: text => options.send(text, true),
      onChange: (state) => { listening.value = state.listening; error.value = state.error },
    })
    window.addEventListener('pagehide', stop)
  })

  onBeforeUnmount(() => {
    window.removeEventListener('pagehide', stop)
    stop()
  })

  // Without a microphone in the call there is nothing to recognise and nothing may keep listening.
  watch(options.micOn, (on) => { if (!on) stop() })

  function start() {
    error.value = null
    controller?.start()
  }

  return {
    supported, listening, error, consented, asking,
    toggle() {
      if (listening.value) return stop()
      if (!supported.value || !options.micOn()) return
      if (!consented.value) { asking.value = true; return }
      start()
    },
    accept() {
      try { localStorage.setItem(CONSENT_KEY, '1') }
      catch { /* the choice then only lasts until the page is closed */ }
      consented.value = true
      asking.value = false
      if (options.micOn()) start()
    },
    decline() { asking.value = false },
    revoke() {
      try { localStorage.removeItem(CONSENT_KEY) }
      catch { /* nothing stored */ }
      consented.value = false
      asking.value = false
      stop()
    },
  }
}
