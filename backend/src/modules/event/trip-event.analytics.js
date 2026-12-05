import mongoose from "mongoose";

import {
  AppError,
} from "../../utils/app-error.js";

import {
  TripEvent,
} from "./trip-event.model.js";

import { Trip } from "../trip/trip.model.js";

import {
  TRIP_EVENT_TYPES,
} from "../../constants/event.constants.js";

const T = TRIP_EVENT_TYPES;

export const getTripAnalytics = async ({
  tripId,
}) => {
  if (!mongoose.isObjectIdOrHexString(tripId)) {
    throw new AppError(
      "Invalid trip ID",
      400,
      "VALIDATION_ERROR"
    );
  }

  const objectId =
    new mongoose.Types.ObjectId(
      String(tripId)
    );

  const trip = await Trip.findById(objectId)
    .select("createdAt eventSequence")
    .lean();

  if (!trip) {
    throw new AppError(
      "Trip not found",
      404,
      "TRIP_NOT_FOUND"
    );
  }

  const [result] = await TripEvent.aggregate([
    {
      $match: {
        tripId: objectId,
      },
    },

    {
      $facet: {
        eventCounts: [
          {
            $group: {
              _id: "$eventType",
              count: {
                $sum: 1,
              },
            },
          },
        ],

        categoryCounts: [
          {
            $group: {
              _id: "$category",
              count: {
                $sum: 1,
              },
            },
          },
        ],

        created: [
          {
            $match: {
              eventType: T.TRIP_CREATED,
            },
          },
          {
            $sort: {
              sequence: 1,
            },
          },
          {
            $limit: 1,
          },
          {
            $project: {
              createdAt: 1,
            },
          },
        ],

        finalized: [
          {
            $match: {
              eventType: T.TRIP_FINALIZED,
            },
          },
          {
            $sort: {
              sequence: -1,
            },
          },
          {
            $limit: 1,
          },
          {
            $project: {
              createdAt: 1,

              finalBudgetMinor:
                "$payload.finalBudgetMinor",
            },
          },
        ],

        conflictMetrics: [
          {
            $match: {
              eventType: {
                $in: [
                  T.CONFLICT_DETECTED,
                  T.CONFLICT_RESOLVED,
                ],
              },
            },
          },

          {
            $group: {
              _id: "$payload.conflictId",

              detected: {
                $max: {
                  $cond: [
                    {
                      $eq: [
                        "$eventType",
                        T.CONFLICT_DETECTED,
                      ],
                    },
                    1,
                    0,
                  ],
                },
              },

              resolved: {
                $max: {
                  $cond: [
                    {
                      $eq: [
                        "$eventType",
                        T.CONFLICT_RESOLVED,
                      ],
                    },
                    1,
                    0,
                  ],
                },
              },
            },
          },

          {
            $match: {
              detected: 1,
            },
          },

          {
            $group: {
              _id: null,

              flagged: {
                $sum: 1,
              },

              resolved: {
                $sum: "$resolved",
              },
            },
          },
        ],

        aiQuestions: [
          {
            $match: {
              eventType: T.AI_QUESTION_ASKED,
            },
          },
          {
            $group: {
              _id: "$payload.questionId",
            },
          },
          {
            $count: "count",
          },
        ],

        peakPresence: [
          {
            $match: {
              eventType: T.PRESENCE_PEAK_UPDATED,
            },
          },
          {
            $group: {
              _id: null,

              peak: {
                $max:
                  "$payload.concurrentParticipants",
              },
            },
          },
        ],

        totalEvents: [
          {
            $count: "count",
          },
        ],
      },
    },
  ]);

  const eventCounts = Object.fromEntries(
    (result?.eventCounts ?? []).map(
      (item) => [
        item._id,
        item.count,
      ]
    )
  );

  const categoryCounts = Object.fromEntries(
    (result?.categoryCounts ?? []).map(
      (item) => [
        item._id,
        item.count,
      ]
    )
  );

  const createdAt =
    result?.created?.[0]?.createdAt ??
    trip.createdAt;

  const finalized =
    result?.finalized?.[0] ?? null;

  const planningDurationSeconds = finalized
    ? Math.max(
        0,

        Math.floor(
          (
            finalized.createdAt.getTime() -
            createdAt.getTime()
          ) / 1000
        )
      )
    : null;

  const conflictsFlagged =
    result?.conflictMetrics?.[0]?.flagged ?? 0;

  const conflictsResolved =
    result?.conflictMetrics?.[0]?.resolved ?? 0;

  const conflictResolutionRate =
    conflictsFlagged > 0
      ? Number(
          (
            conflictsResolved /
            conflictsFlagged
          ).toFixed(4)
        )
      : null;

  return {
    tripId: objectId,

    planningDurationSeconds,

    peakConcurrentParticipants:
      result?.peakPresence?.[0]?.peak ?? null,

    aiQuestionsAsked:
      result?.aiQuestions?.[0]?.count ?? 0,

    conflictsFlagged,
    conflictsResolved,

    unresolvedConflicts:
      conflictsFlagged - conflictsResolved,

    conflictResolutionRate,

    finalBudgetMinor:
      finalized?.finalBudgetMinor ?? null,

    votesResolved:
      eventCounts[T.VOTE_RESOLVED] ?? 0,

    versionConflicts:
      eventCounts[T.VERSION_CONFLICT] ?? 0,

    reconciliationCount:
      eventCounts[T.STATE_RECONCILED] ?? 0,

    totalEvents:
      result?.totalEvents?.[0]?.count ?? 0,

    eventCounts,
    categoryCounts,

    generatedAt: new Date(),
  };
};