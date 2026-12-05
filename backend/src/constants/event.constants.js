export const TRIP_EVENT_TYPES = Object.freeze({
  // Trip lifecycle
  TRIP_CREATED: "trip.created",
  TRIP_UPDATED: "trip.updated",
  TRIP_FINALIZED: "trip.finalized",
  TRIP_COMPLETED: "trip.completed",
  TRIP_CANCELLED: "trip.cancelled",

  // Membership
  MEMBER_JOINED: "trip.member.joined",
  MEMBER_LEFT: "trip.member.left",
  MEMBER_REMOVED: "trip.member.removed",
  MEMBER_MUTED: "trip.member.muted",
  MEMBER_UNMUTED: "trip.member.unmuted",

  // Leader moderation
  LEADER_TRANSFERRED: "trip.leader.transferred",
  ROOM_LOCKED: "trip.room.locked",
  ROOM_UNLOCKED: "trip.room.unlocked",

  // Itinerary
  ITEM_PINNED: "trip.item.pinned",
  ITEM_MOVED: "trip.item.moved",
  ITEM_UPDATED: "trip.item.updated",
  ITEM_REMOVED: "trip.item.removed",
  ITEM_LOCKED: "trip.item.locked",
  ITEM_UNLOCKED: "trip.item.unlocked",

  // Voting
  VOTE_OPENED: "trip.vote.open",
  VOTE_CAST: "trip.vote.cast",
  VOTE_RESOLVED: "trip.vote.resolved",
  VOTE_CANCELLED: "trip.vote.cancelled",

  // Chat
  CHAT_MESSAGE_SENT: "trip.chat.message",
  CHAT_MESSAGE_DELETED: "trip.chat.deleted",

  // AI Concierge
  AI_QUESTION_ASKED: "trip.ai.question",
  AI_SUGGESTION_GENERATED: "trip.ai.suggestion",

  // Logistics
  CONFLICT_DETECTED: "trip.conflict.detected",
  CONFLICT_RESOLVED: "trip.conflict.resolved",

  // Budget
  BUDGET_UPDATED: "trip.budget.updated",
  BUDGET_SPLIT_UPDATED: "trip.budget.split.updated",

  // Synchronization
  VERSION_CONFLICT: "trip.sync.version_conflict",
  STATE_RECONCILED: "trip.sync.reconciled",

  // Presence analytics
  PRESENCE_PEAK_UPDATED: "trip.presence.peak_updated",
});

export const EVENT_ACTOR_TYPES = Object.freeze({
  USER: "user",
  SYSTEM: "system",
});

export const EVENT_CATEGORIES = Object.freeze({
  TRIP: "trip",
  MEMBERSHIP: "membership",
  MODERATION: "moderation",
  ITINERARY: "itinerary",
  VOTING: "voting",
  CHAT: "chat",
  AI: "ai",
  CONFLICT: "conflict",
  BUDGET: "budget",
  SYNC: "sync",
  PRESENCE: "presence",
});

const T = TRIP_EVENT_TYPES;
const C = EVENT_CATEGORIES;

export const EVENT_CATEGORY_MAP = Object.freeze({
  [T.TRIP_CREATED]: C.TRIP,
  [T.TRIP_UPDATED]: C.TRIP,
  [T.TRIP_FINALIZED]: C.TRIP,
  [T.TRIP_COMPLETED]: C.TRIP,
  [T.TRIP_CANCELLED]: C.TRIP,

  [T.MEMBER_JOINED]: C.MEMBERSHIP,
  [T.MEMBER_LEFT]: C.MEMBERSHIP,

  [T.MEMBER_REMOVED]: C.MODERATION,
  [T.MEMBER_MUTED]: C.MODERATION,
  [T.MEMBER_UNMUTED]: C.MODERATION,
  [T.LEADER_TRANSFERRED]: C.MODERATION,
  [T.ROOM_LOCKED]: C.MODERATION,
  [T.ROOM_UNLOCKED]: C.MODERATION,

  [T.ITEM_PINNED]: C.ITINERARY,
  [T.ITEM_MOVED]: C.ITINERARY,
  [T.ITEM_UPDATED]: C.ITINERARY,
  [T.ITEM_REMOVED]: C.ITINERARY,
  [T.ITEM_LOCKED]: C.ITINERARY,
  [T.ITEM_UNLOCKED]: C.ITINERARY,

  [T.VOTE_OPENED]: C.VOTING,
  [T.VOTE_CAST]: C.VOTING,
  [T.VOTE_RESOLVED]: C.VOTING,
  [T.VOTE_CANCELLED]: C.VOTING,

  [T.CHAT_MESSAGE_SENT]: C.CHAT,
  [T.CHAT_MESSAGE_DELETED]: C.CHAT,

  [T.AI_QUESTION_ASKED]: C.AI,
  [T.AI_SUGGESTION_GENERATED]: C.AI,

  [T.CONFLICT_DETECTED]: C.CONFLICT,
  [T.CONFLICT_RESOLVED]: C.CONFLICT,

  [T.BUDGET_UPDATED]: C.BUDGET,
  [T.BUDGET_SPLIT_UPDATED]: C.BUDGET,

  [T.VERSION_CONFLICT]: C.SYNC,
  [T.STATE_RECONCILED]: C.SYNC,

  [T.PRESENCE_PEAK_UPDATED]: C.PRESENCE,
});

export const EVENT_LIMITS = Object.freeze({
  DEFAULT_PAGE_SIZE: 50,
  MAX_PAGE_SIZE: 200,
  MAX_PAYLOAD_BYTES: 8192,
  MAX_EVENT_ID_LENGTH: 128,
  MAX_SEQUENCE: Number.MAX_SAFE_INTEGER,
});

export const EVENT_ERROR_CODES = Object.freeze({
  TRIP_NOT_FOUND: "EVENT_TRIP_NOT_FOUND",
  INVALID_EVENT: "INVALID_TRIP_EVENT",
  IDEMPOTENCY_CONFLICT: "EVENT_IDEMPOTENCY_CONFLICT",
  SEQUENCE_EXHAUSTED: "EVENT_SEQUENCE_EXHAUSTED",
});