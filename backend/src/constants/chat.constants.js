export const MESSAGE_TYPES = Object.freeze({
  CHAT: "chat",
  AI_ANSWER: "ai_answer",
  SYSTEM: "system",
  CONFLICT: "conflict",
});

export const CHAT_LIMITS = Object.freeze({
  MAX_MESSAGE_LENGTH: 2000,
  MAX_GENERATED_MESSAGE_LENGTH: 8000,

  DEFAULT_PAGE_SIZE: 30,
  MAX_PAGE_SIZE: 100,

  MAX_REACTIONS: 50,
  MAX_AI_SOURCES: 10,
});

export const REACTION_TYPES = Object.freeze({
  LIKE: "👍",
  LOVE: "❤️",
  LAUGH: "😂",
  SURPRISED: "😮",
  SAD: "😢",
  FIRE: "🔥",
});

export const SYSTEM_MESSAGE_TYPES = Object.freeze({
  MEMBER_JOINED: "member_joined",
  MEMBER_LEFT: "member_left",
  MEMBER_REMOVED: "member_removed",
  LEADER_TRANSFERRED: "leader_transferred",
  ROOM_LOCKED: "room_locked",
  ROOM_UNLOCKED: "room_unlocked",
  VOTE_OPENED: "vote_opened",
  VOTE_RESOLVED: "vote_resolved",
  ITINERARY_LOCKED: "itinerary_locked",
});

export const CONFLICT_TYPES = Object.freeze({
  TIME_OVERLAP: "time_overlap",
  BUDGET_EXCEEDED: "budget_exceeded",
});

export const CHAT_ERROR_CODES = Object.freeze({
  NOT_FOUND: "CHAT_MESSAGE_NOT_FOUND",
  NOT_ALLOWED: "CHAT_NOT_ALLOWED",
  MEMBER_MUTED: "CHAT_MEMBER_MUTED",
  ROOM_LOCKED: "CHAT_ROOM_LOCKED",
  INVALID_REPLY: "CHAT_INVALID_REPLY",
  INVALID_CURSOR: "CHAT_INVALID_CURSOR",
  MESSAGE_DELETED: "CHAT_MESSAGE_DELETED",
  IDEMPOTENCY_CONFLICT: "CHAT_IDEMPOTENCY_CONFLICT",
  REACTION_LIMIT: "CHAT_REACTION_LIMIT",
});