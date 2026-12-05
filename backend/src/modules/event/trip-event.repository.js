import { Trip } from "../trip/trip.model.js";

import {
  TripEvent,
} from "./trip-event.model.js";

import {
  EVENT_LIMITS,
} from "../../constants/event.constants.js";

export const allocateEventSequence = async ({
  tripId,
  dbSession,
}) => {
  if (!dbSession?.inTransaction()) {
    throw new Error(
      "Event sequence allocation requires a transaction"
    );
  }

  const trip = await Trip.findOneAndUpdate(
    {
      _id: tripId,

      $or: [
        {
          eventSequence: {
            $lt: EVENT_LIMITS.MAX_SEQUENCE,
          },
        },
        {
          eventSequence: {
            $exists: false,
          },
        },
      ],
    },

    {
      $inc: {
        eventSequence: 1,
      },
    },

    {
      returnDocument: "after",
      session: dbSession,

      projection: {
        eventSequence: 1,
      },

      timestamps: false,
    }
  ).lean();

  return trip?.eventSequence ?? null;
};

export const createTripEvent = async ({
  data,
  dbSession,
}) => {
  if (!dbSession?.inTransaction()) {
    throw new Error(
      "Event insertion requires a transaction"
    );
  }

  const event = new TripEvent(data);

  return event.save({
    session: dbSession,
  });
};

export const findTripEventByEventId = async ({
  tripId,
  eventId,
  dbSession = null,
}) => {
  return TripEvent.findOne({
    tripId,
    eventId,
  })
    .select("+requestHash")
    .session(dbSession)
    .lean();
};

export const findTripEvents = async ({
  tripId,
  afterSequence = 0,
  limit = EVENT_LIMITS.DEFAULT_PAGE_SIZE,
  category,
}) => {
  const filter = {
    tripId,

    sequence: {
      $gt: afterSequence,
    },
  };

  if (category) {
    filter.category = category;
  }

  const events = await TripEvent.find(filter)
    .sort({
      sequence: 1,
    })
    .limit(limit + 1)
    .lean();

  const hasMore = events.length > limit;

  const items = events.slice(0, limit);

  const nextCursor =
    items.length > 0
      ? items[items.length - 1].sequence
      : afterSequence;

  return {
    items,

    pagination: {
      limit,
      hasMore,
      nextCursor,
    },
  };
};