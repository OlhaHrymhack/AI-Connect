import { z } from 'zod'
import { ROOM_ID } from '../../../shared/contracts/rest'
import { streamSuggestion } from '../../services/ai/assistant'
import { isAllowedOrigin } from '../../utils/origin'

const schema = z.object({ roomId: z.string().regex(ROOM_ID), mode: z.enum(['reply', 'topic']) }).strict()

export default defineEventHandler(async (event) => {
  const fail = (status: number, code: string) => {
    setResponseStatus(event, status)
    return { code, message: 'Copilot request rejected.' }
  }
  const { origin, body } = await roomRequest(event)
  if (!isAllowedOrigin(origin, useRuntimeConfig().allowedOrigin)) return fail(403, 'FORBIDDEN_ORIGIN')
  const token = /^Bearer (\S+)$/i.exec(getRequestHeader(event, 'authorization') ?? '')?.[1]
  if (!token) return fail(401, 'UNAUTHORIZED')
  let input
  try {
    input = schema.parse(JSON.parse(body ?? ''))
  }
  catch {
    return fail(400, 'INVALID')
  }
  const auth = roomStore.authenticate(input.roomId, token)
  if (!auth) return fail(401, 'UNAUTHORIZED')
  const { room, participant } = auth
  if (!participant.consentToAi) return fail(403, 'NO_CONSENT')
  if (participant.assistant) return fail(409, 'BUSY')
  const ai = roomAi()
  if (!ai.client) return fail(503, 'AI_UNAVAILABLE')
  const { res } = event.node
  if (res.destroyed) return
  if (!ai.breaker.allow()) {
    ai.reject(room.id, 'assistant', 'breaker')
    return fail(503, 'AI_UNAVAILABLE')
  }
  if (!ai.budget.take(room.id, participant.id)) {
    ai.breaker.cancel()
    ai.reject(room.id, 'assistant', 'rate_limited')
    return fail(429, 'RATE_LIMITED')
  }

  const controller = new AbortController()
  participant.assistant = controller
  const close = () => controller.abort()
  res.once('close', close)
  try {
    res.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-store, no-transform',
      'x-accel-buffering': 'no',
    })
    await streamSuggestion(ai, room, participant, input.mode, controller.signal, (name, data) => {
      if (!res.destroyed) res.write(`event: ${name}\ndata: ${JSON.stringify(data)}\n\n`)
    })
  }
  finally {
    res.off('close', close)
    delete participant.assistant
    if (!res.destroyed) res.end()
  }
})
