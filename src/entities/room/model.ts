// What the client knows about a room. Pure, so it can be tested without a browser.
import { LIMITS } from '../../../shared/contracts/limits'
import type { ChatMessage, Metrics, PublicParticipant, ServerEvent } from '../../../shared/contracts/ws'

/** State of the own connection to the server. */
export type Phase = 'connecting' | 'online' | 'reconnecting' | 'offline' | 'expired' | 'unauthorized' | 'replaced'

export interface RoomState {
  selfId: string | null
  participants: PublicParticipant[]
  messages: ChatMessage[]
  /** Sent but not yet confirmed; re-sent after a reconnect, the server drops repeats. */
  pending: { clientMessageId: string, text: string, consentVersion?: number, voice?: boolean }[]
  metrics?: Metrics
  /** Error code from the server; the interface picks the wording. */
  notice: 'INVALID' | 'RATE_LIMITED' | null
}

export type RoomStatus = 'waiting' | 'connected' | 'disconnected' | 'error'

export const createRoomState = (): RoomState =>
  ({ selfId: null, participants: [], messages: [], pending: [], notice: null })

function upsert(state: RoomState, participant: PublicParticipant) {
  const index = state.participants.findIndex(p => p.id === participant.id)
  if (index < 0) state.participants.push(participant)
  else state.participants[index] = participant
}

function confirm(state: RoomState, message: ChatMessage) {
  if (message.senderId === state.selfId)
    state.pending = state.pending.filter(p => p.clientMessageId !== message.clientMessageId)
}

export function applyServerEvent(state: RoomState, event: ServerEvent): void {
  switch (event.type) {
    case 'room:metrics':
      state.metrics = event.metrics
      break
    case 'room:joined':
      state.metrics = event.metrics
      state.selfId = event.self.id
      state.participants = [...event.participants]
      state.messages = [...event.messages]
      state.notice = null
      event.messages.forEach(message => confirm(state, message))
      break
    case 'room:participant-joined':
      upsert(state, event.participant)
      break
    case 'room:participant-left': {
      const participant = state.participants.find(p => p.id === event.participantId)
      if (participant) participant.online = false
      break
    }
    case 'room:consent-updated': {
      const participant = state.participants.find(p => p.id === event.participantId)
      if (participant) {
        participant.consentToAi = event.consentToAi
        participant.consentVersion = event.consentVersion
      }
      if (!event.consentToAi) {
        if (event.participantId === state.selfId) {
          for (const item of state.pending) delete item.consentVersion
        }
        for (const message of state.messages) {
          if (message.senderId === event.participantId) message.aiAllowed = false
        }
      }
      break
    }
    case 'chat:translation': {
      const message = state.messages.find(m => m.id === event.messageId)
      if (message) message.translation = { status: event.status, text: event.text, reason: event.reason }
      break
    }
    case 'chat:ack':
      state.pending = state.pending.filter(p => p.clientMessageId !== event.clientMessageId)
      state.notice = null
      break
    case 'chat:message':
      if (!state.messages.some(m => m.id === event.message.id)) state.messages.push(event.message)
      if (state.messages.length > LIMITS.maxMessages) state.messages.shift()
      confirm(state, event.message)
      state.notice = null
      break
    case 'error':
      state.notice = event.code
      break
  }
}

export function roomStatus(state: RoomState, phase: Phase): RoomStatus {
  if (phase === 'expired' || phase === 'unauthorized' || phase === 'replaced') return 'error'
  if (phase === 'reconnecting' || phase === 'offline') return 'disconnected'
  const peer = state.participants.find(p => p.id !== state.selfId)
  if (phase === 'connecting' || !peer) return 'waiting'
  return peer.online ? 'connected' : 'disconnected'
}
