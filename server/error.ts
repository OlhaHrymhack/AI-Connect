// Never return or log exception messages, headers, URLs or payloads.
interface ResponseWriter {
  headersSent: boolean
  statusCode: number
  setHeader: (key: string, value: string) => void
  end: (body?: string) => void
}

export default function handleError(error: Error & { statusCode?: number }, event: { node: { res: ResponseWriter } }) {
  const { res } = event.node
  if (res.headersSent) return res.end()
  const status = error.statusCode ?? 500
  const clientError = Number.isInteger(status) && status >= 400 && status < 500
  res.statusCode = clientError ? status : 500
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  res.end(JSON.stringify(clientError
    ? { code: 'REQUEST_ERROR', message: 'Request rejected.' }
    : { code: 'INTERNAL_ERROR', message: 'Internal server error.' }))
}
