export const ITINERARY_STAGE = Object.freeze({
  DRAFTING: "drafting",
  VOTING: "voting",
  LOCKED: "locked",
});

export const ITINERARY_ACTION = Object.freeze({
  MOVE: "move",
  EDIT: "edit",
  REMOVE: "remove",
  OPEN_VOTE: "open_vote",
  CANCEL_VOTE: "cancel_vote",
  RESOLVE_VOTE: "resolve_vote",
  LOCK: "lock",
  UNLOCK: "unlock",
});

export const ITINERARY_LIMITS = Object.freeze({
  MAX_DAY_INDEX: 364,
  MAX_NOTES_LENGTH: 1000,
  INITIAL_VERSION: 0,
});

export const ITINERARY_ERROR_CODES = Object.freeze({
  VERSION_CONFLICT: "ITINERARY_VERSION_CONFLICT",
  INVALID_TRANSITION: "INVALID_ITINERARY_TRANSITION",
  ITEM_NOT_FOUND: "ITINERARY_ITEM_NOT_FOUND",
  FORBIDDEN_ACTION: "ITINERARY_FORBIDDEN_ACTION",
  INVALID_TIME_SLOT: "INVALID_TIME_SLOT",
});