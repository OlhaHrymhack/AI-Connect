import { randomUUID } from 'node:crypto'

export default defineEventHandler(({ node: { req, res } }) => {
  const requestId = randomUUID()
  const start = performance.now()
  const method = req.method
  res.once('finish', () => {
    // Never serialize the request, URL, headers, exception or response body.
    console.info(JSON.stringify({
      method, status: res.statusCode, durationMs: Math.round(performance.now() - start), requestId,
    }))
  })
})
