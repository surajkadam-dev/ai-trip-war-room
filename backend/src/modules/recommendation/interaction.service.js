import { AppError } from "../../utils/app-error.js";

import { User } from "../user/user.model.js";
import { Trip } from "../trip/trip.model.js";

import {
  TripMember,
} from "../trip/trip.member.model.js";

import { Venue } from "../venue/venue.model.js";

import {
  USER_STATUS,
} from "../../constants/user.constants.js";

import {
  TRIP_MEMBER_STATUS,
  TRIP_STATUS,
} from "../../constants/trip.constants.js";

import {
  VENUE_STATUS,
} from "../../constants/venue.constants.js";

import {
  INTERACTION_TYPES,
  INTERACTION_SOURCES,
  INTERACTION_ERROR_CODES,
} from "../../constants/interaction.constants.js";

import {
  clientInteractionSchema,
  internalInteractionSchema,
} from "./interaction.validation.js";

import {
  createInteraction,
  findInteractionByEventId,
} from "./interaction.repository.js";

const validateInput = (schema, input) => {
  const result = schema.safeParse(input);

  if (!result.success) {
    throw new AppError(
      "Invalid interaction request",
      400,
      "VALIDATION_ERROR",
      result.error.issues
    );
  }

  return result.data;
};

const INTERNAL_SOURCES = Object.freeze({
  [INTERACTION_TYPES.PIN]:
    INTERACTION_SOURCES.ITINERARY,

  [INTERACTION_TYPES.VOTE]:
    INTERACTION_SOURCES.VOTING,

  [INTERACTION_TYPES.COMPLETE]:
    INTERACTION_SOURCES.TRIP_COMPLETION,
});

const ensureSameInteraction = (
  existing,
  expected
) => {
  const same =
    String(existing.tripId) ===
      String(expected.tripId) &&
    String(existing.venueId) ===
      String(expected.venueId) &&
    existing.interactionType ===
      expected.interactionType &&
    existing.source === expected.source;

  if (!same) {
    throw new AppError(
      "Event ID was already used for another interaction",
      409,
      INTERACTION_ERROR_CODES.IDEMPOTENCY_CONFLICT
    );
  }
};

const persistInteraction = async ({
  tripId,
  actorUserId,
  data,
  dbSession = null,
}) => {
  // Sequential queries also support transaction sessions.
  const user = await User.findOne({
    _id: actorUserId,
    status: USER_STATUS.ACTIVE,
  })
    .session(dbSession)
    .lean();

  const trip = await Trip.findById(tripId)
    .session(dbSession)
    .lean();

  const member = await TripMember.findOne({
    tripId,
    userId: actorUserId,
    status: TRIP_MEMBER_STATUS.ACTIVE,
  })
    .session(dbSession)
    .lean();

  if (!user || !trip || !member) {
    throw new AppError(
      "You cannot record interactions for this trip",
      403,
      INTERACTION_ERROR_CODES.NOT_ALLOWED
    );
  }

  const lookup = {
    userId: actorUserId,
    eventId: data.eventId,
    dbSession,
  };

  const expected = {
    tripId,
    venueId: data.venueId,
    interactionType: data.interactionType,
    source: data.source,
  };

  const existing =
    await findInteractionByEventId(lookup);

  if (existing) {
    ensureSameInteraction(existing, expected);

    return {
      interaction: existing,
      duplicate: true,
    };
  }

  const venue = await Venue.findOne({
    _id: data.venueId,
    status: VENUE_STATUS.ACTIVE,
  })
    .session(dbSession)
    .lean();

  if (!venue) {
    throw new AppError(
      "Venue not found",
      404,
      INTERACTION_ERROR_CODES.VENUE_NOT_FOUND
    );
  }

  if (venue.destination !== trip.destination) {
    throw new AppError(
      "Venue does not belong to the trip destination",
      400,
      INTERACTION_ERROR_CODES.INVALID_DESTINATION
    );
  }

  if (
    data.interactionType ===
      INTERACTION_TYPES.COMPLETE &&
    trip.status !== TRIP_STATUS.COMPLETED
  ) {
    throw new AppError(
      "Trip has not been completed",
      409,
      INTERACTION_ERROR_CODES.NOT_ALLOWED
    );
  }

  // Co-travel history is recorded only for completed trips.
  let coTraveledWith = [];

  if (trip.status === TRIP_STATUS.COMPLETED) {
    const members = await TripMember.find({
      tripId,

      userId: {
        $ne: actorUserId,
      },

      status: TRIP_MEMBER_STATUS.ACTIVE,
    })
      .select("userId")
      .session(dbSession)
      .lean();

    coTraveledWith = members.map(
      (member) => member.userId
    );
  }

  try {
    const interaction = await createInteraction(
      {
        userId: actorUserId,
        tripId,
        venueId: venue._id,

        destination: venue.destination,
        category: venue.category,

        activityCategories:
          venue.activityCategories,

        interactionType: data.interactionType,
        source: data.source,
        eventId: data.eventId,
        coTraveledWith,
      },
      dbSession
    );

    return {
      interaction: interaction.toJSON(),
      duplicate: false,
    };
  } catch (error) {
    // Duplicate key errors inside transactions must
    // be handled by the transaction's caller.
    if (error.code === 11000 && !dbSession) {
      const duplicate =
        await findInteractionByEventId(lookup);

      if (duplicate) {
        ensureSameInteraction(
          duplicate,
          expected
        );

        return {
          interaction: duplicate,
          duplicate: true,
        };
      }
    }

    throw error;
  }
};

// Public client interaction tracking
export const recordInteraction = async ({
  tripId,
  actorUserId,
  input,
}) => {
  const data = validateInput(
    clientInteractionSchema,
    input
  );

  return persistInteraction({
    tripId,
    actorUserId,
    data,
  });
};

// Trusted backend operation only
export const recordInternalInteraction = async ({
  tripId,
  actorUserId,
  input,
  dbSession = null,
}) => {
  const data = validateInput(
    internalInteractionSchema,
    input
  );

  return persistInteraction({
    tripId,
    actorUserId,

    data: {
      ...data,
      source:
        INTERNAL_SOURCES[data.interactionType],
    },

    dbSession,
  });
};