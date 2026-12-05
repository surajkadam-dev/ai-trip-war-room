import mongoose from "mongoose";

import { createHash } from "node:crypto";

import {
  AppError,
} from "../../utils/app-error.js";

import { Trip } from "../trip/trip.model.js";

import {
  EVENT_CATEGORY_MAP,
  EVENT_ERROR_CODES,
  EVENT_LIMITS,
} from "../../constants/event.constants.js";

import {
  tripEventInputSchema,
  EVENT_PAYLOAD_SCHEMAS,
  eventQuerySchema,
} from "./trip-event.validation.js";

import {
  allocateEventSequence,
  createTripEvent,
  findTripEventByEventId,
  findTripEvents,
} from "./trip-event.repository.js";

// Normalize object key order so equivalent JSON
// objects produce the same fingerprint.
const canonicalize = (value) => {
  if (Array.isArray(value)) {
    return value.map(canonicalize);
  }

  if (
    value !== null &&
    typeof value === "object"
  ) {
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [
          key,
          canonicalize(value[key]),
        ])
    );
  }

  return value;
};

const generateRequestHash = (data) => {
  const normalized = canonicalize({
    tripId: data.tripId,
    eventType: data.eventType,
    actorType: data.actorType,
    actorUserId: data.actorUserId,
    payload: data.payload,
  });

  return createHash("sha256")
    .update(JSON.stringify(normalized))
    .digest("hex");
};

const sanitizeEvent = (event) => {
  const {
    requestHash,
    ...safeEvent
  } = event;

  return safeEvent;
};

const validateEvent = (input) => {
  const result =
    tripEventInputSchema.safeParse(input);

  if (!result.success) {
    throw new AppError(
      "Invalid trip event",
      400,
      EVENT_ERROR_CODES.INVALID_EVENT,
      result.error.issues
    );
  }

  const data = result.data;

  const payloadSchema =
    EVENT_PAYLOAD_SCHEMAS[data.eventType];

  if (!payloadSchema) {
    throw new AppError(
      "Unsupported event type",
      400,
      EVENT_ERROR_CODES.INVALID_EVENT
    );
  }

  const payloadResult =
    payloadSchema.safeParse(data.payload);

  if (!payloadResult.success) {
    throw new AppError(
      "Invalid event payload",
      400,
      EVENT_ERROR_CODES.INVALID_EVENT,
      payloadResult.error.issues
    );
  }

  const payload = payloadResult.data;

  const payloadSize = Buffer.byteLength(
    JSON.stringify(payload),
    "utf8"
  );

  if (
    payloadSize > EVENT_LIMITS.MAX_PAYLOAD_BYTES
  ) {
    throw new AppError(
      "Event payload is too large",
      400,
      EVENT_ERROR_CODES.INVALID_EVENT
    );
  }

  return {
    ...data,
    payload,

    category:
      EVENT_CATEGORY_MAP[data.eventType],
  };
};

const handleExistingEvent = ({
  existing,
  requestHash,
}) => {
  if (existing.requestHash !== requestHash) {
    throw new AppError(
      "Event ID was already used for different data",
      409,
      EVENT_ERROR_CODES.IDEMPOTENCY_CONFLICT
    );
  }

  return {
    event: sanitizeEvent(existing),
    duplicate: true,
  };
};

const persistEvent = async ({
  data,
  requestHash,
  dbSession,
}) => {
  const existing =
    await findTripEventByEventId({
      tripId: data.tripId,
      eventId: data.eventId,
      dbSession,
    });

  if (existing) {
    return handleExistingEvent({
      existing,
      requestHash,
    });
  }

  const sequence =
    await allocateEventSequence({
      tripId: data.tripId,
      dbSession,
    });

  if (sequence === null) {
    const tripExists = await Trip.exists({
      _id: data.tripId,
    }).session(dbSession);

    if (!tripExists) {
      throw new AppError(
        "Trip not found",
        404,
        EVENT_ERROR_CODES.TRIP_NOT_FOUND
      );
    }

    throw new AppError(
      "Event sequence cannot be allocated",
      409,
      EVENT_ERROR_CODES.SEQUENCE_EXHAUSTED
    );
  }

  const event = await createTripEvent({
    data: {
      ...data,
      sequence,
      requestHash,
      schemaVersion: 1,
    },

    dbSession,
  });

  return {
    event: event.toJSON(),
    duplicate: false,
  };
};

// Internal service only.
// Never expose this function as a generic public API.
export const recordTripEvent = async (
  input,
  dbSession = null
) => {
  const data = validateEvent(input);

  const requestHash =
    generateRequestHash(data);

  // Participate in an existing business transaction.
  if (dbSession) {
    if (!dbSession.inTransaction()) {
      throw new Error(
        "Provided session has no active transaction"
      );
    }

    return persistEvent({
      data,
      requestHash,
      dbSession,
    });
  }

  // Otherwise create our own transaction.
  const session = await mongoose.startSession();

  try {
    return await session.withTransaction(
      async () => {
        return persistEvent({
          data,
          requestHash,
          dbSession: session,
        });
      },

      {
        readConcern: {
          level: "snapshot",
        },

        writeConcern: {
          w: "majority",
        },

        readPreference: "primary",
      }
    );
  } catch (error) {
    // Handle a duplicate event committed by
    // another concurrent request.
    if (error.code === 11000) {
      const existing =
        await findTripEventByEventId({
          tripId: data.tripId,
          eventId: data.eventId,
        });

      if (existing) {
        return handleExistingEvent({
          existing,
          requestHash,
        });
      }
    }

    throw error;
  } finally {
    await session.endSession();
  }
};

// Internal read service.
// Caller must enforce trip membership and audit permissions.
export const getTripEventHistory = async ({
  tripId,
  input = {},
}) => {
  if (!mongoose.isObjectIdOrHexString(tripId)) {
    throw new AppError(
      "Invalid trip ID",
      400,
      "VALIDATION_ERROR"
    );
  }

  const result =
    eventQuerySchema.safeParse(input);

  if (!result.success) {
    throw new AppError(
      "Invalid event history query",
      400,
      "VALIDATION_ERROR",
      result.error.issues
    );
  }

  return findTripEvents({
    tripId,
    ...result.data,
  });
};