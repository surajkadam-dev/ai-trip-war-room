import {
  ITINERARY_STAGE,
  ITINERARY_ACTION,
  ITINERARY_ERROR_CODES,
} from "../../constants/itinerary.constants.js";

import {
  TRIP_ROLES,
} from "../../constants/roles.js";

import { AppError } from "../../utils/app-error.js";

const TRANSITIONS = Object.freeze({
  [ITINERARY_STAGE.DRAFTING]: Object.freeze({
    [ITINERARY_ACTION.MOVE]:
      ITINERARY_STAGE.DRAFTING,

    [ITINERARY_ACTION.EDIT]:
      ITINERARY_STAGE.DRAFTING,

    [ITINERARY_ACTION.REMOVE]:
      ITINERARY_STAGE.DRAFTING,

    [ITINERARY_ACTION.OPEN_VOTE]:
      ITINERARY_STAGE.VOTING,

    [ITINERARY_ACTION.LOCK]:
      ITINERARY_STAGE.LOCKED,
  }),

  [ITINERARY_STAGE.VOTING]: Object.freeze({
    [ITINERARY_ACTION.CANCEL_VOTE]:
      ITINERARY_STAGE.DRAFTING,

    [ITINERARY_ACTION.RESOLVE_VOTE]:
      ITINERARY_STAGE.LOCKED,
  }),

  [ITINERARY_STAGE.LOCKED]: Object.freeze({
    [ITINERARY_ACTION.UNLOCK]:
      ITINERARY_STAGE.DRAFTING,
  }),
});

const LEADER_ONLY_ACTIONS = new Set([
  ITINERARY_ACTION.LOCK,
  ITINERARY_ACTION.UNLOCK,
  ITINERARY_ACTION.CANCEL_VOTE,
]);

export const getNextItineraryStage = ({
  currentStage,
  action,
  actorRole,
  isSystem = false,
}) => {
  // Vote resolution is an internal system action
  if (action === ITINERARY_ACTION.RESOLVE_VOTE) {
    if (!isSystem) {
      throw new AppError(
        "Only the voting engine can resolve a vote",
        403,
        ITINERARY_ERROR_CODES.FORBIDDEN_ACTION
      );
    }
  } else {
    // Only planners and leaders can mutate items
    if (
      ![
        TRIP_ROLES.PLANNER,
        TRIP_ROLES.LEADER,
      ].includes(actorRole)
    ) {
      throw new AppError(
        "You cannot modify itinerary items",
        403,
        ITINERARY_ERROR_CODES.FORBIDDEN_ACTION
      );
    }

    if (
      LEADER_ONLY_ACTIONS.has(action) &&
      actorRole !== TRIP_ROLES.LEADER
    ) {
      throw new AppError(
        "This action requires leader permissions",
        403,
        ITINERARY_ERROR_CODES.FORBIDDEN_ACTION
      );
    }
  }

  const allowedActions = TRANSITIONS[currentStage];

  if (
    !allowedActions ||
    !Object.hasOwn(allowedActions, action)
  ) {
    throw new AppError(
      `Action '${action}' is not allowed in '${currentStage}' stage`,
      409,
      ITINERARY_ERROR_CODES.INVALID_TRANSITION
    );
  }

  return allowedActions[action];
};