// Sliding windows shared by all AI operations in this process.
export function createAiBudget(hourly: number, daily: number, now = Date.now) {
  const hours: number[] = []
  const days: number[] = []
  const participants = new Map<string, number[]>()
  const rooms = new Map<string, { count: number, until: number }>()
  function prune(list: number[], cutoff: number) {
    while (list.length && list[0]! <= cutoff) list.shift()
  }
  return {
    /** Current use of the process-wide windows, for the health check. */
    usage() {
      const at = now()
      prune(hours, at - 3600000)
      prune(days, at - 86400000)
      return { hourUsed: hours.length, hourLimit: hourly, dayUsed: days.length, dayLimit: daily }
    },
    take(roomId: string, participantId: string) {
      const at = now()
      for (const [id, list] of participants) {
        prune(list, at - 60000)
        if (!list.length) participants.delete(id)
      }
      for (const [id, room] of rooms) if (room.until <= at) rooms.delete(id)
      prune(hours, at - 3600000)
      prune(days, at - 86400000)
      const user = participants.get(participantId) ?? []
      const room = rooms.get(roomId) ?? { count: 0, until: at + 3600000 }
      if (user.length >= 10 || room.count >= 50 || !(hours.length < hourly && days.length < daily)) return false
      user.push(at)
      hours.push(at)
      days.push(at)
      room.count++
      participants.set(participantId, user)
      rooms.set(roomId, room)
      return true
    },
  }
}
