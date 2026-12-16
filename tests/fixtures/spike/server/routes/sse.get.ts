export default defineEventHandler((event) => {
  const { res } = event.node
  res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' })
  res.write('data: start\n\n')
  const timer = setInterval(() => res.write('data: tick\n\n'), 50)
  return new Promise<void>((resolve) => {
    res.on('close', () => {
      clearInterval(timer)
      counter.closed += 1
      resolve()
    })
  })
})
