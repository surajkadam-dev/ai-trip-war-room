export const TRIP_STATUS = Object.freeze({
  PLANNING: "planning",
  FINALIZED: "finalized",
  COMPLETED: "completed",
  CANCELLED: "cancelled",
});

export const TRIP_MEMBER_STATUS = Object.freeze({
  ACTIVE: "active",
  LEFT: "left",
  REMOVED: "removed",
});

export const BUDGET_SPLIT_TYPES = Object.freeze({
  EQUAL: "equal",
  WEIGHTED: "weighted",
});

export const TRIP_LIMITS = Object.freeze({
  MAX_PARTICIPANTS: 50,
  MIN_PARTICIPANTS: 1,
  DEFAULT_RADIUS_KM: 2,
  DEFAULT_TRAVEL_BUFFER_MINUTES: 30,
  INVITE_CODE_LENGTH: 10,
});