export const LIMITS = {
  nameLength: 40,
  maxParticipants: 2,
  roomTtlMs: 60 * 60 * 1000,
  maxLiveRooms: 50,
  createPerIp: 5,
  createWindowMs: 10 * 60 * 1000,
  joinPerIp: 20,
  joinWindowMs: 60 * 1000,
  maxBodyBytes: 8 * 1024,
} as const
