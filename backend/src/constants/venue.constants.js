export const VENUE_CATEGORIES = Object.freeze({
  BREAKFAST: "breakfast",
  LUNCH: "lunch",
  DINNER: "dinner",
  CAFE: "cafe",
  ACCOMMODATION: "accommodation",
  ACTIVITY: "activity",
  ATTRACTION: "attraction",
  SHOPPING: "shopping",
});

export const VENUE_STATUS = Object.freeze({
  ACTIVE: "active",
  INACTIVE: "inactive",
});

export const PRICE_UNITS = Object.freeze({
  PER_PERSON: "per_person",
  PER_PERSON_PER_NIGHT: "per_person_per_night",
});

export const VENUE_LIMITS = Object.freeze({
  DEFAULT_RADIUS_KM: 2,
  MAX_RADIUS_KM: 50,
  DEFAULT_RESULT_LIMIT: 50,
  MAX_RESULT_LIMIT: 200,
});

export const AI_RANKING_WEIGHTS = Object.freeze({
  PROXIMITY: 0.4,
  RATING: 0.3,
  BUDGET_HEADROOM: 0.3,
});