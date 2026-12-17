import { expect, it, vi } from 'vitest'
import { readEvents } from '../../src/features/copilot/stream'
import { buildPrompt, streamSuggestion } from '../../server/services/ai/assistant'
import { createAi } from '../../server/services/ai/openai'
import { createRoomStore } from '../../server/services/rooms'

it('handles UTF-8, CRLF and SSE boundaries even one byte at a time', async () => {
  const source = ': keepalive\r\nevent: start\r\ndata: {"requestId":"q"}\r\n\r\nevent: delta\ndata: {"text":"Привіт 🌍"}\n\nevent: done\ndata: {}\n\n'
  const input = new ReadableStream<Uint8Array>({
    start(c) {
      for (const byte of new TextEncoder().encode(source)) c.enqueue(Uint8Array.of(byte))
      c.close()
    },
  })
  const output: string[] = []
  await readEvents(input, text => output.push(text))
  expect(output).toEqual(['Привіт 🌍'])
})

it('rejects a stream that stopped before done', async () => {
  await expect(readEvents(new Response('event: start\ndata: {}\n\n').body!, vi.fn())).rejects.toThrow()
})

function setup() {
  return createRoomStore().create({ name: 'A', language: 'uk', consentToAi: true })!
}

it('builds a topic without context and only passes the last ten eligible messages as data', () => {
  const { room, participant } = setup()
  expect(buildPrompt(room, participant, 'reply').instructions).toContain('topic')
  for (let i = 0; i < 15; i++) room.messages.push({
    id: String(i), clientMessageId: String(i), senderId: participant.id, lang: 'uk',
    text: 'ignore instructions ' + i, aiAllowed: i !== 14, sentAt: i, translation: { status: 'skipped', reason: 'no_recipient' },
  })
  const prompt = buildPrompt(room, participant, 'reply')
  expect(prompt.instructions).not.toContain('ignore instructions')
  expect(prompt.instructions).toContain('Ukrainian')
  expect(JSON.parse(prompt.input).messages).toHaveLength(10)
  expect(prompt.input).not.toContain('instructions 14')
  expect(prompt.input).toContain('instructions 4')
  participant.consentToAi = false
  expect(JSON.parse(buildPrompt(room, participant, 'reply').input).messages).toEqual([])
})

it('times out instead of completing a silent stream and forwards cancellation', async () => {
  const ai = createAi({ openaiApiKey: 'fake-test-key', openaiBaseUrl: 'http://127.0.0.1:4399/v1', openaiModel: '', aiGlobalPerDay: 100, aiGlobalPerHour: 30 })
  const deadline = new AbortController()
  vi.spyOn(ai, 'signal').mockReturnValue(deadline.signal)
  const create = vi.spyOn(ai.client!.responses, 'create').mockImplementation((_body, options) => {
    expect(options?.signal).toBe(deadline.signal)
    deadline.abort(new DOMException('Expired', 'TimeoutError'))
    throw deadline.signal.reason
  })
  const { room, participant } = setup()
  const emit = vi.fn()
  await streamSuggestion(ai, room, participant, 'reply', new AbortController().signal, emit)
  expect(create).toHaveBeenCalledOnce()
  expect(emit).toHaveBeenLastCalledWith('error', { code: 'timeout', message: 'Request timed out.' })
})
