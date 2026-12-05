import { ItineraryItem } from "./itinerary.model.js";

import {
  ITINERARY_STAGE,
  ITINERARY_ERROR_CODES,
} from "../../constants/itinerary.constants.js";

import { AppError } from "../../utils/app-error.js";

// Create an itinerary item
export const createItineraryItem = async (
  data,
  dbSession = null
) => {
  const item = new ItineraryItem(data);

  return item.save({
    session: dbSession,
  });
};

// Find an active item within a trip
export const findItineraryItemById = async (
  tripId,
  itemId
) => {
  return ItineraryItem.findOne({
    _id: itemId,
    tripId,
    isDeleted: false,
  }).lean();
};

// Retrieve the persisted itinerary board
export const findItineraryByTripId = async (
  tripId
) => {
  return ItineraryItem.find({
    tripId,
    isDeleted: false,
  })
    .sort({
      dayIndex: 1,
      startTime: 1,
      _id: 1,
    })
    .lean();
};

// Atomically move an itinerary item
export const moveItineraryItem = async ({
  tripId,
  itemId,
  expectedVersion,
  dayIndex,
  startTime,
  endTime,
  actorUserId,
  dbSession = null,
}) => {
  // Validate cross-field constraints explicitly
  if (
    !(startTime instanceof Date) ||
    !(endTime instanceof Date) ||
    !Number.isFinite(startTime.getTime()) ||
    !Number.isFinite(endTime.getTime()) ||
    endTime <= startTime
  ) {
    throw new AppError(
      "Invalid itinerary time slot",
      400,
      ITINERARY_ERROR_CODES.INVALID_TIME_SLOT
    );
  }

  if (
    !Number.isSafeInteger(expectedVersion) ||
    expectedVersion < 0 ||
    expectedVersion >= Number.MAX_SAFE_INTEGER
  ) {
    throw new AppError(
      "Invalid expected version",
      400,
      "INVALID_POSITION_VERSION"
    );
  }

  return ItineraryItem.findOneAndUpdate(
    {
      _id: itemId,
      tripId,
      isDeleted: false,
      lifecycleStage: ITINERARY_STAGE.DRAFTING,
      positionVersion: expectedVersion,
    },
    {
      $set: {
        dayIndex,
        startTime,
        endTime,
        lastModifiedByUserId: actorUserId,
      },

      $inc: {
        positionVersion: 1,
      },
    },
    {
      returnDocument: "after",
      runValidators: true,
      session: dbSession,
    }
  ).lean();
};

// Persist a validated lifecycle transition
export const updateItineraryStage = async ({
  tripId,
  itemId,
  expectedVersion,
  currentStage,
  nextStage,
  actorUserId,
  dbSession = null,
}) => {
  if (
    !Number.isSafeInteger(expectedVersion) ||
    expectedVersion < 0 ||
    expectedVersion >= Number.MAX_SAFE_INTEGER
  ) {
    throw new AppError(
      "Invalid expected version",
      400,
      "INVALID_POSITION_VERSION"
    );
  }

  const isLocked =
    nextStage === ITINERARY_STAGE.LOCKED;

  return ItineraryItem.findOneAndUpdate(
    {
      _id: itemId,
      tripId,
      isDeleted: false,
      lifecycleStage: currentStage,
      positionVersion: expectedVersion,
    },
    {
      $set: {
        lifecycleStage: nextStage,
        lastModifiedByUserId: actorUserId,

        lockedAt: isLocked ? new Date() : null,

        lockedByUserId:
          isLocked ? actorUserId : null,
      },

      $inc: {
        positionVersion: 1,
      },
    },
    {
      returnDocument: "after",
      runValidators: true,
      session: dbSession,
    }
  ).lean();
};

// Soft-delete a drafting item
export const softDeleteItineraryItem = async ({
  tripId,
  itemId,
  expectedVersion,
  actorUserId,
  dbSession = null,
}) => {
  if (
    !Number.isSafeInteger(expectedVersion) ||
    expectedVersion < 0 ||
    expectedVersion >= Number.MAX_SAFE_INTEGER
  ) {
    throw new AppError(
      "Invalid expected version",
      400,
      "INVALID_POSITION_VERSION"
    );
  }

  return ItineraryItem.findOneAndUpdate(
    {
      _id: itemId,
      tripId,
      isDeleted: false,
      lifecycleStage: ITINERARY_STAGE.DRAFTING,
      positionVersion: expectedVersion,
    },
    {
      $set: {
        isDeleted: true,
        deletedAt: new Date(),
        deletedByUserId: actorUserId,
        lastModifiedByUserId: actorUserId,
      },

      $inc: {
        positionVersion: 1,
      },
    },
    {
      returnDocument: "after",
      runValidators: true,
      session: dbSession,
    }
  ).lean();
};