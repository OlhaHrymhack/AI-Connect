import { LIMITS } from '../../../shared/contracts/limits'

/** Thresholds for turning recognised speech into chat messages (ADR-015). */
export const VOICE = {
  pauseMs: 2500,
  maxChars: 200,
  minWords: 2,
  minGapMs: 3000,
  maxRestarts: 5,
  restartDelayMs: 300,
  messageLimit: LIMITS.messageLength,
} as const

export type VoiceError = 'denied' | 'audioCapture' | 'network' | 'restarts' | 'failed'
export interface VoiceState { listening: boolean, error: VoiceError | null }

/** The part of the browser SpeechRecognition API that the controller relies on. */
export interface RecognitionLike {
  lang: string
  continuous: boolean
  interimResults: boolean
  onresult: ((event: { resultIndex: number, results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null
  onerror: ((event: { error: string }) => void) | null
  onend: (() => void) | null
  start: () => void
  stop: () => void
  abort: () => void
}

interface Options {
  create: () => RecognitionLike
  language: () => string
  onPhrase: (text: string) => void
  onChange: (state: VoiceState) => void
}

const FATAL: Record<string, VoiceError> = {
  'not-allowed': 'denied',
  'service-not-allowed': 'denied',
  'audio-capture': 'audioCapture',
  'network': 'network',
}
// These end a session the browser will simply restart.
const NORMAL = new Set(['no-speech', 'aborted'])

const words = (text: string) => text.split(/\s+/).filter(Boolean).length

/**
 * Turns browser speech recognition into chat messages. Pure logic: no DOM, so timing
 * and the restart rules are tested with fake timers.
 */
export function createVoiceController(options: Options) {
  let recognition: RecognitionLike | null = null
  let active = false
  let buffer = ''
  let restarts = 0
  let lastSentAt = -Infinity
  let pauseTimer: ReturnType<typeof setTimeout> | undefined
  let restartTimer: ReturnType<typeof setTimeout> | undefined

  const report = (error: VoiceError | null = null) => options.onChange({ listening: active, error })

  function clearTimers() {
    clearTimeout(pauseTimer)
    clearTimeout(restartTimer)
    pauseTimer = restartTimer = undefined
  }

  function release() {
    const current = recognition
    recognition = null
    if (!current) return
    current.onresult = current.onerror = current.onend = null
    try { current.abort?.() }
    catch { /* already stopped */ }
  }

  function fail(error: VoiceError) {
    active = false
    buffer = ''
    clearTimers()
    release()
    report(error)
  }

  function flush() {
    pauseTimer = undefined
    if (!active) return
    const text = buffer.trim()
    if (words(text) < VOICE.minWords) { buffer = ''; return }
    const wait = lastSentAt + VOICE.minGapMs - Date.now()
    if (wait > 0) { schedule(wait); return }
    buffer = ''
    lastSentAt = Date.now()
    options.onPhrase(text.slice(0, VOICE.messageLimit))
  }

  function schedule(delay: number) {
    clearTimeout(pauseTimer)
    pauseTimer = setTimeout(flush, delay)
  }

  function begin(reuse?: RecognitionLike) {
    const next = reuse ?? options.create()
    next.lang = options.language()
    next.continuous = true
    next.interimResults = false
    next.onresult = (event) => {
      restarts = 0
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i]
        if (!result?.isFinal) continue
        const transcript = result[0]?.transcript?.trim()
        if (transcript) buffer = buffer ? `${buffer} ${transcript}` : transcript
      }
      if (!buffer) return
      schedule(buffer.length >= VOICE.maxChars ? 0 : VOICE.pauseMs)
    }
    next.onerror = (event) => {
      if (NORMAL.has(event.error)) return
      fail(FATAL[event.error] ?? 'failed')
    }
    next.onend = () => {
      if (!active) return
      if (restarts >= VOICE.maxRestarts) return fail('restarts')
      restarts++
      restartTimer = setTimeout(() => {
        restartTimer = undefined
        // A browser lets an ended recognition object start again.
        if (active && recognition === next) begin(next)
      }, VOICE.restartDelayMs)
    }
    recognition = next
    try { next.start() }
    catch { fail('failed') }
  }

  return {
    start() {
      if (active) return
      active = true
      restarts = 0
      report()
      begin()
    },
    /** Stops listening. What was not sent yet is dropped, so revoking consent leaves nothing behind. */
    stop() {
      if (!active && !recognition) return
      active = false
      buffer = ''
      clearTimers()
      release()
      report()
    },
  }
}
