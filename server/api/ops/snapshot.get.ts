export default defineEventHandler(event => opsGuard(event) ?? opsSnapshot())
