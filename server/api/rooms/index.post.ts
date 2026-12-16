export default defineEventHandler(async (event) => {
  const { status, body } = roomApi.create(await roomRequest(event))
  setResponseStatus(event, status)
  return body
})
