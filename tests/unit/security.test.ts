import { expect, it, vi } from 'vitest'
import handleError from '../../server/error'

it('never serializes or logs raw exceptions, request data, or stack traces', () => {
  const res = { headersSent: false, statusCode: 0, setHeader: vi.fn(), end: vi.fn() }
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  try {
    handleError(Object.assign(new Error('private-message'), { statusCode: 500, data: { token: 'private-token' } }), { node: { res } })
    expect(res.statusCode).toBe(500)
    expect(JSON.parse(res.end.mock.calls[0]![0])).toEqual({ code: 'INTERNAL_ERROR', message: 'Internal server error.' })
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/private|stack/i)
    res.headersSent = true
    handleError(new Error('private-message'), { node: { res } })
    expect(res.end).toHaveBeenLastCalledWith()
  }
  finally {
    log.mockRestore()
  }
})
