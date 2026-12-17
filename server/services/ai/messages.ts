import type { ChatMessage, ServerEvent, Translation } from '../../../shared/contracts/ws'
import type { Participant, Room, RoomStore } from '../rooms'
import type { Translate } from './translate'

export function createMessageTranslations(
  store: RoomStore,
  online: (roomId: string, participantId: string) => boolean,
  publish: (roomId: string, event: ServerEvent) => void,
  translate?: Translate,
) {
  const active = new WeakMap<Room, AbortController>()

  function disconnected(id: string) {
    const room = store.get(id)
    if (!room) return
    active.get(room)?.abort()
    active.delete(room)
  }

  function plan(room: Room, sender: Participant): Translation {
    if (!sender.consentToAi) return { status: 'skipped', reason: 'no_consent' }
    const other = room.participants.find(p => p !== sender)
    if (!other || !online(room.id, other.id)) return { status: 'skipped', reason: 'no_recipient' }
    if (other.language === sender.language) return { status: 'skipped', reason: 'same_language' }
    return { status: 'pending' }
  }

  function update(room: Room, message: ChatMessage, translation: Translation) {
    message.translation = translation
    publish(room.id, { type: 'chat:translation', messageId: message.id, ...translation })
  }

  async function run(room: Room, message: ChatMessage, requester: Participant) {
    if (message.translation.status !== 'pending') return
    const recipient = room.participants.find(p => p.id !== message.senderId)!
    let controller = active.get(room)
    if (!controller) {
      controller = new AbortController()
      active.set(room, controller)
    }
    let result: Translation
    try {
      result = await translate?.({
        roomId: room.id, participantId: requester.id, text: message.text,
        target: recipient.language, signal: AbortSignal.any([room.lifetime.signal, controller.signal]),
      }) ?? { status: 'failed', reason: 'unavailable' }
    }
    catch {
      result = { status: 'failed', reason: 'upstream' }
    }
    if (store.get(room.id) === room && room.messages.includes(message)) update(room, message, result)
  }

  function retry(roomId: string, messageId: string, token: string) {
    const auth = store.authenticate(roomId, token)
    if (!auth) return 401
    const { room, participant } = auth
    const message = room.messages.find(m => m.id === messageId)
    if (!message) return 404
    const { status, reason } = message.translation
    if (status !== 'failed' && !(status === 'skipped' && reason === 'no_recipient')) return 409
    const author = room.participants.find(p => p.id === message.senderId)!
    if (!message.aiAllowed || !author.consentToAi) return 403
    const next = plan(room, author)
    if (next.reason === 'no_recipient') return 409
    update(room, message, next)
    void run(room, message, participant)
    return 202
  }

  return { plan, run, retry, disconnected }
}
