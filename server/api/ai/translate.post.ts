import { z } from 'zod'
import { ROOM_ID } from '../../../shared/contracts/rest'
import { isAllowedOrigin } from '../../utils/origin'

const bodySchema = z.object({ roomId: z.string().regex(ROOM_ID), messageId: z.string().uuid() }).strict()
const errors = {
  400: ['INVALID', 'Invalid request.'],
  401: ['UNAUTHORIZED', 'Authentication required.'],
  403: ['NO_CONSENT', 'Author consent required.'],
  404: ['NOT_FOUND', 'Message not found.'],
  409: ['CONFLICT', 'Translation cannot be retried.'],
} as const

export default defineEventHandler(async (event) => {
  const { origin, body } = await roomRequest(event)
  if (!isAllowedOrigin(origin, useRuntimeConfig().allowedOrigin)) {
    setResponseStatus(event, 403)
    return { code: 'FORBIDDEN_ORIGIN', message: 'Origin not allowed.' }
  }
  const token = /^Bearer (\S+)$/i.exec(getRequestHeader(event, 'authorization') ?? '')?.[1]
  let input
  try {
    input = body && bodySchema.parse(JSON.parse(body))
  }
  catch {
    input = null
  }
  const status = !token ? 401 : !input ? 400 : realtime.retryTranslation(input.roomId, input.messageId, token)
  setResponseStatus(event, status)
  if (status === 202) return { accepted: true }
  const [code, message] = errors[status]
  return { code, message }
})
