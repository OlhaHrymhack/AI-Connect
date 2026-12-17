// Server-sent snapshots, only while a client is connected. At most MAX_STREAMS at once.
const MAX_STREAMS = 3
const EVERY_MS = 5000
let open = 0

export default defineEventHandler(async (event) => {
  const denied = opsGuard(event)
  if (denied) return denied
  const { res } = event.node
  if (open >= MAX_STREAMS) {
    setResponseStatus(event, 429)
    return { code: 'RATE_LIMITED', message: 'Too many streams.' }
  }
  if (res.destroyed) return
  open++
  let timer: ReturnType<typeof setInterval> | undefined
  try {
    res.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-store, no-transform',
      'x-accel-buffering': 'no',
    })
    const send = () => {
      try {
        if (!res.destroyed) res.write(`event: snapshot\ndata: ${JSON.stringify(opsSnapshot())}\n\n`)
      }
      catch {
        // A failing snapshot ends this stream only; it never reaches the process.
        res.end()
      }
    }
    send()
    timer = setInterval(send, EVERY_MS)
    await new Promise<void>(resolve => res.once('close', resolve))
  }
  finally {
    clearInterval(timer)
    open--
  }
})
