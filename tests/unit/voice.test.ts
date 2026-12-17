import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createVoiceController, VOICE } from '../../src/features/voice/controller'
import type { RecognitionLike } from '../../src/features/voice/controller'

class FakeRecognition implements RecognitionLike {
  lang = ''
  continuous = false
  interimResults = true
  onresult: RecognitionLike['onresult'] = null
  onerror: RecognitionLike['onerror'] = null
  onend: RecognitionLike['onend'] = null
  starts = 0
  aborted = 0
  start() { this.starts++ }
  stop() {}
  abort() { this.aborted++ }
  say(transcript: string, isFinal = true) {
    this.onresult?.({ resultIndex: 0, results: [Object.assign([{ transcript }], { isFinal })] })
  }
}

function setup(language = 'uk-UA') {
  const instances: FakeRecognition[] = []
  const phrases: string[] = []
  const changes: { listening: boolean, error: string | null }[] = []
  const controller = createVoiceController({
    create: () => { const r = new FakeRecognition(); instances.push(r); return r },
    language: () => language,
    onPhrase: text => phrases.push(text),
    onChange: state => changes.push({ ...state }),
  })
  return { controller, instances, phrases, changes, current: () => instances.at(-1)! }
}

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(1_000_000) })
afterEach(() => { vi.useRealTimers() })

describe('voice controller', () => {
  it('starts recognition in the chosen language and reports the state', () => {
    const { controller, current, changes } = setup('en-US')
    expect(changes).toEqual([])
    controller.start()
    expect(current().lang).toBe('en-US')
    expect(current().continuous).toBe(true)
    expect(current().interimResults).toBe(false)
    expect(current().starts).toBe(1)
    expect(changes.at(-1)).toEqual({ listening: true, error: null })
  })

  it('joins final results into one phrase after the pause and not earlier', () => {
    const { controller, current, phrases } = setup()
    controller.start()
    current().say('привіт як')
    current().say('справи')
    vi.advanceTimersByTime(VOICE.pauseMs - 1)
    expect(phrases).toEqual([])
    vi.advanceTimersByTime(1)
    expect(phrases).toEqual(['привіт як справи'])
  })

  it('a new result restarts the pause', () => {
    const { controller, current, phrases } = setup()
    controller.start()
    current().say('перше слово')
    vi.advanceTimersByTime(VOICE.pauseMs - 100)
    current().say('друге слово')
    vi.advanceTimersByTime(VOICE.pauseMs - 100)
    expect(phrases).toEqual([])
    vi.advanceTimersByTime(100)
    expect(phrases).toEqual(['перше слово друге слово'])
  })

  it('ignores interim results', () => {
    const { controller, current, phrases } = setup()
    controller.start()
    current().say('це ще не готово', false)
    vi.advanceTimersByTime(VOICE.pauseMs * 2)
    expect(phrases).toEqual([])
  })

  it('sends at once when the text reaches the size limit', () => {
    const { controller, current, phrases } = setup()
    controller.start()
    const long = Array.from({ length: 40 }, () => 'слово').join(' ')
    expect(long.length).toBeGreaterThanOrEqual(VOICE.maxChars)
    current().say(long)
    vi.advanceTimersByTime(0)
    expect(phrases).toEqual([long])
  })

  it('drops a phrase shorter than two words', () => {
    const { controller, current, phrases } = setup()
    controller.start()
    current().say('так')
    vi.advanceTimersByTime(VOICE.pauseMs * 2)
    expect(phrases).toEqual([])
  })

  it('never sends more often than the minimum gap', () => {
    const { controller, current, phrases } = setup()
    controller.start()
    current().say('перша фраза тут')
    vi.advanceTimersByTime(VOICE.pauseMs)
    expect(phrases).toHaveLength(1)
    const firstSentAt = Date.now()
    // A long second phrase is ready at once, 1 s later, but has to wait for the gap.
    vi.advanceTimersByTime(1000)
    current().say(Array.from({ length: 40 }, () => 'слово').join(' '))
    vi.advanceTimersByTime(VOICE.minGapMs - 1000 - 1)
    expect(phrases).toHaveLength(1)
    vi.advanceTimersByTime(1)
    expect(phrases).toHaveLength(2)
    expect(Date.now() - firstSentAt).toBe(VOICE.minGapMs)
  })

  it('cuts a phrase that is longer than a chat message', () => {
    const { controller, current, phrases } = setup()
    controller.start()
    current().say('а'.repeat(600) + ' ' + 'б'.repeat(600))
    vi.advanceTimersByTime(0)
    expect(phrases).toHaveLength(1)
    expect(phrases[0]!.length).toBeLessThanOrEqual(VOICE.messageLimit)
  })

  it('stop discards what was not sent, aborts and does not restart', () => {
    const { controller, current, phrases, changes } = setup()
    controller.start()
    const recognition = current()
    recognition.say('ще не відправлено')
    controller.stop()
    expect(recognition.aborted).toBe(1)
    expect(changes.at(-1)).toEqual({ listening: false, error: null })
    recognition.onend?.()
    vi.advanceTimersByTime(VOICE.pauseMs * 3)
    expect(phrases).toEqual([])
    expect(recognition.starts).toBe(1)
  })

  it('restarts after the browser ends the session', () => {
    const { controller, current } = setup()
    controller.start()
    current().onend?.()
    vi.advanceTimersByTime(VOICE.restartDelayMs)
    expect(current().starts).toBe(2)
  })

  it('gives up after five restarts in a row without any speech', () => {
    const { controller, current, changes } = setup()
    controller.start()
    for (let i = 0; i < VOICE.maxRestarts; i++) {
      current().onend?.()
      vi.advanceTimersByTime(VOICE.restartDelayMs)
    }
    expect(changes.at(-1)).toEqual({ listening: true, error: null })
    current().onend?.()
    vi.advanceTimersByTime(VOICE.restartDelayMs * 3)
    expect(changes.at(-1)).toEqual({ listening: false, error: 'restarts' })
  })

  it('speech resets the restart counter', () => {
    const { controller, current, changes } = setup()
    controller.start()
    for (let round = 0; round < 3; round++) {
      for (let i = 0; i < VOICE.maxRestarts; i++) {
        current().onend?.()
        vi.advanceTimersByTime(VOICE.restartDelayMs)
      }
      current().say('щось сказано')
    }
    expect(changes.at(-1)).toEqual({ listening: true, error: null })
  })

  it.each([
    ['not-allowed', 'denied'],
    ['service-not-allowed', 'denied'],
    ['audio-capture', 'audioCapture'],
    ['network', 'network'],
    ['language-not-supported', 'failed'],
  ])('maps the error %s to %s and stops', (code, error) => {
    const { controller, current, changes } = setup()
    controller.start()
    current().onerror?.({ error: code })
    expect(changes.at(-1)).toEqual({ listening: false, error })
    current().onend?.()
    vi.advanceTimersByTime(VOICE.restartDelayMs * 3)
    expect(current().starts).toBe(1)
  })

  it('treats no-speech and aborted as normal and keeps listening', () => {
    const { controller, current, changes } = setup()
    controller.start()
    current().onerror?.({ error: 'no-speech' })
    current().onerror?.({ error: 'aborted' })
    expect(changes.at(-1)).toEqual({ listening: true, error: null })
  })

  it('start twice does not create a second session', () => {
    const { controller, instances } = setup()
    controller.start()
    controller.start()
    expect(instances).toHaveLength(1)
  })

  it('reports a failed start instead of throwing', () => {
    const changes: { listening: boolean, error: string | null }[] = []
    const controller = createVoiceController({
      create: () => ({ ...new FakeRecognition(), start() { throw new Error('busy') } }) as unknown as RecognitionLike,
      language: () => 'en-US',
      onPhrase: () => {},
      onChange: state => changes.push({ ...state }),
    })
    expect(() => controller.start()).not.toThrow()
    expect(changes.at(-1)).toEqual({ listening: false, error: 'failed' })
  })
})
