import { expect, it, vi } from 'vitest'
import type { Translate } from '../../server/services/ai/translate'
import { createAiBudget } from '../../server/services/ai/budget'
import { createRoomStore } from '../../server/services/rooms'
import { createRealtime } from '../../server/services/realtime'
import type { ServerEvent, Translation } from '../../shared/contracts/ws'

it('reserves atomically across participant, room, hour and day windows', () => {
  let time = 0
  const budget = createAiBudget(30, 31, () => time)
  for (let i = 0; i < 10; i++) expect(budget.take('room', 'a')).toBe(true)
  expect(budget.take('room', 'a')).toBe(false)
  for (let i = 0; i < 20; i++) expect(budget.take('room', String(i))).toBe(true)
  expect(budget.take('other', 'b')).toBe(false)
  time += 3600000
  expect(budget.take('other', 'b')).toBe(true)
  expect(budget.take('other', 'b')).toBe(false)
  time += 86400000
  expect(budget.take('other', 'b')).toBe(true)
  const roomBudget = createAiBudget(100, 100, () => time)
  for (let i = 0; i < 50; i++) expect(roomBudget.take('r', String(i))).toBe(true)
  expect(roomBudget.take('r', 'new')).toBe(false)
  expect(createAiBudget(0, 100).take('r', 'new')).toBe(false)
})

function setup() {
  const store = createRoomStore()
  const host = store.create({ name: 'A', language: 'uk', consentToAi: true })!
  const { room } = host
  const translate = vi.fn<Translate>(async (): Promise<Translation> => ({ status: 'completed', text: 'Hello' }))
  const rt = createRealtime({ store, translate })
  const events: ServerEvent[] = []
  const connect = (id: string, token: string) => {
    rt.open({ id, send: data => events.push(JSON.parse(data)), close: () => {} })
    rt.message(id, JSON.stringify({ type: 'auth', roomId: room.id, token }))
  }
  connect('a', host.participant.token)
  const guest = (language: 'uk' | 'en' = 'en') => {
    const b = store.join(room.id, { name: 'B', language, consentToAi: false })
    if (typeof b !== 'string') connect('b', b.participant.token)
  }
  const send = (id: string, consentVersion = host.participant.consentVersion) => rt.message('a', JSON.stringify({ type: 'chat:send', clientMessageId: id, text: 'Привіт', consentVersion }))
  const consent = (consentToAi: boolean) => rt.message('a', JSON.stringify({ type: 'consent:update', consentToAi }))
  const retry = (token = host.participant.token) => rt.retryTranslation(room.id, room.messages[0]!.id, token)
  return { events, send, guest, room, consent, retry, translate, rt }
}

it('delivers the original before translation and deduplicates retries and frames', async () => {
  const { send, guest, room, events, translate, retry } = setup()
  guest()
  send('one')
  send('one')
  expect(room.messages[0]?.translation.status).toBe('pending')
  expect(events.some(e => e.type === 'chat:translation')).toBe(false)
  expect(retry()).toBe(409)
  await vi.waitFor(() => expect(room.messages[0]?.translation).toEqual({ status: 'completed', text: 'Hello' }))
  expect(retry()).toBe(409)
  expect(translate).toHaveBeenCalledTimes(1)
  expect(events.filter(e => e.type === 'chat:translation')).toHaveLength(2)
})

it('allows a manual retry after a recipient joins and rejects invalid tokens', async () => {
  const { send, guest, room, retry, translate } = setup()
  send('one')
  expect(room.messages[0]?.translation).toEqual({ status: 'skipped', reason: 'no_recipient' })
  expect(translate).not.toHaveBeenCalled()
  guest()
  expect(retry('wrong')).toBe(401)
  expect(retry('')).toBe(401)
  expect(retry()).toBe(202)
  await vi.waitFor(() => expect(room.messages[0]?.translation.status).toBe('completed'))
})

it('never sends same-language or unconsented messages, including after consent changes', () => {
  const { send, guest, consent, room, retry, translate } = setup()
  send('one')
  consent(false)
  send('two')
  consent(true)
  guest('uk')
  expect(retry()).toBe(403)
  send('three')
  expect(room.messages.map(m => m.translation.reason)).toEqual(['no_recipient', 'no_consent', 'same_language'])
  expect(translate).not.toHaveBeenCalled()
})

it('aborts in-flight work when the last socket leaves and keeps the original', async () => {
  const { guest, room, send, rt, translate } = setup()
  guest()
  let signal: AbortSignal | undefined
  translate.mockImplementationOnce(async (input) => {
    signal = input.signal
    return { status: 'failed', reason: 'timeout' }
  })
  send('one')
  rt.closed('a')
  expect(signal?.aborted).toBe(false)
  rt.closed('b')
  expect(signal?.aborted).toBe(true)
  expect(room.messages[0]?.text).toBe('Привіт')
})

it('rejects a delayed pre-revocation frame even if the client missed the consent events', () => {
  const { guest, send, room, consent, translate } = setup()
  guest()
  consent(false)
  consent(true)
  send('old', 0)
  expect(room.messages[0]?.aiAllowed).toBe(false)
  expect(translate).not.toHaveBeenCalled()
})
