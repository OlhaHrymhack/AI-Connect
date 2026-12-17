import assert from 'node:assert/strict'

const url = 'http://127.0.0.1:4324'
const headers = { 'Content-Type': 'application/json', 'Accept': 'application/json, text/event-stream' }
let id = 0
async function rpc(method, params, notify = false) {
  const response = await fetch(url + '/mcp', {
    method: 'POST', headers,
    body: JSON.stringify({ jsonrpc: '2.0', id: notify ? undefined : ++id, method, params }),
  })
  assert.ok(response.ok, String(response.status))
  const session = response.headers.get('mcp-session-id')
  if (session) headers['mcp-session-id'] = session
  if (notify) return
  const text = await response.text()
  const message = JSON.parse(text.match(/^data: (.+)$/m)?.[1] ?? text)
  assert.ok(!message.error, JSON.stringify(message.error))
  return message.result
}
assert.match(await (await fetch(url)).text(), /Пам’ять проєкту/)
assert.equal((await fetch(url + '/search', { method: 'POST', headers: { Origin: 'https://example.org' } })).status, 403)
await rpc('initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'test', version: '1' } })
await rpc('notifications/initialized', {}, true)
const { tools } = await rpc('tools/list', {})
assert.deepEqual(tools.map(t => t.name).sort(), ['search_graph', 'search_memory'])
for (const [name, query] of [['search_memory', 'Copilot'], ['search_graph', 'translate']]) {
  const result = await rpc('tools/call', { name, arguments: { query } })
  assert.ok(!result.isError, result.content[0].text)
  const data = JSON.parse(result.content[0].text)
  const hits = Array.isArray(data) ? data : data.results
  assert.ok(hits.length)
  assert.match(JSON.stringify(hits), new RegExp(query, 'i'))
  console.log(name, hits.length, hits[0].qn ?? hits[0].title)
}
