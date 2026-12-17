export default defineEventHandler(async (event) => {
  const { status, body } = roomApi.join(getRouterParam(event, 'id') ?? '', await roomRequest(event))
  setResponseStatus(event, status)
  return body
})
