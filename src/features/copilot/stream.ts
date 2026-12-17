// Decode bytes before splitting lines: UTF-8 and the CRLF pair can cross chunk boundaries.
export async function readEvents(stream: ReadableStream<Uint8Array>, append: (text: string) => void) {
  const reader = stream.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let started = false
  try {
    for (;;) {
      const { value, done } = await reader.read()
      buffer += decoder.decode(value, { stream: !done })
      let boundary
      while ((boundary = /\r?\n\r?\n/.exec(buffer))) {
        const lines = buffer.slice(0, boundary.index).split(/\r?\n/)
        buffer = buffer.slice(boundary.index + boundary[0].length)
        const event = lines.find(line => line.startsWith('event:'))?.slice(6).trim()
        if (!event) continue
        const data = JSON.parse(lines.filter(line => line.startsWith('data:')).map(line => line.slice(5).trimStart()).join('\n'))
        if (event === 'start') started = true
        else if (!started) throw new Error('Missing start')
        else if (event === 'delta' && typeof data.text === 'string') append(data.text)
        else if (event === 'done') return
        else throw new Error(data.code === 'timeout' ? 'timeout' : 'upstream')
      }
      if (done) throw new Error('Incomplete stream')
    }
  }
  finally {
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}
