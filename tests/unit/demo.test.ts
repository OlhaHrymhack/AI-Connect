import { expect, it, vi } from 'vitest'
import { createRoomApi } from '../../server/services/roomApi'
import { createRoomStore } from '../../server/services/rooms'
import { createRealtime } from '../../server/services/realtime'
import type { RoomAccess } from '../../shared/contracts/rest'
import type { ServerEvent } from '../../shared/contracts/ws'

it.each(['uk', 'en'] as const)('creates a full, rate-limited demo with a mock peer for %s', async (language) => {
  const store = createRoomStore()
  const api = createRoomApi({ store, allowedOrigin: () => 'https://local.test' })
  const req = { origin: 'https://local.test', ip: 'local', body: JSON.stringify({ name: 'Me', demo: true, consentToAi: true, language }) }
  const access = api.create(req).body as RoomAccess
  expect(api.join(access.roomId, req).status).toBe(403)
  const room = store.get(access.roomId)!
  const target = language === 'uk' ? 'en' : 'uk'
  expect(room.participants[1]?.language).toBe(target)
  expect(room.messages.length).toBeGreaterThan(1)
  expect(room.messages.every(m => m.translation.reason === 'demo')).toBe(true)
  for (let i = 0; i < 4; i++) expect(api.create(req).status).toBe(201)
  expect(api.create(req).status).toBe(429)
  const translate = vi.fn(async () => ({ status: 'completed' as const, text: 'test' }))
  const iceServers = vi.fn(async () => [])
  const events: ServerEvent[] = []
  const rt = createRealtime({ store, translate, iceServers })
  rt.open({ id: 'me', send: data => events.push(JSON.parse(data)), close: vi.fn() })
  rt.message('me', JSON.stringify({ type: 'auth', roomId: access.roomId, token: access.token }))
  expect(iceServers).not.toHaveBeenCalled()
  expect(events[0]).toMatchObject({ type: 'room:joined', participants: [{ online: true }, { online: true }] })
  expect(translate).not.toHaveBeenCalled()
  rt.message('me', JSON.stringify({ type: 'chat:send', text: 'Hello', clientMessageId: 'one', consentVersion: 0 }))
  expect(translate).toHaveBeenCalledWith(expect.objectContaining({ target }))
})
