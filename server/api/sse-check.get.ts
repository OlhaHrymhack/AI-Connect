// TEMPORARY (T-007): proves that the hosting proxy forwards SSE in chunks. Removed right after the check.
export default defineEventHandler((event) => {
  const { res } = event.node
  res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' })
  let n = 0
  res.write('data: 0\n\n')
  return new Promise<void>((resolve) => {
    const timer = setInterval(() => {
      n += 1
      res.write(`data: ${n}\n\n`)
      if (n >= 4) {
        clearInterval(timer)
        res.end()
        resolve()
      }
    }, 1000)
    res.on('close', () => {
      clearInterval(timer)
      resolve()
    })
  })
})
