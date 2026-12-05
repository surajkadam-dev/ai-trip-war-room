import assert from "node:assert/strict";
import mongoose from "mongoose";
import bcrypt from "bcryptjs";

import { randomUUID } from "node:crypto";

import {
  connectDB,
  disconnectDB,
} from "../src/config/database.js";

import { env } from "../src/config/env.js";

import logger from "../src/config/logger.js";

import { User } from
  "../src/modules/user/user.model.js";

import { Trip } from
  "../src/modules/trip/trip.model.js";

import { TripMember } from
  "../src/modules/trip/trip.member.model.js";

import { TripEvent } from
  "../src/modules/event/trip-event.model.js";

import { TRIP_ROLES } from
  "../src/constants/roles.js";

import {
  TRIP_EVENT_TYPES,
  EVENT_ACTOR_TYPES,
} from "../src/constants/event.constants.js";

import {
  recordTripEvent,
  getTripEventHistory,
} from "../src/modules/event/trip-event.service.js";

import {
  getTripAnalytics,
} from "../src/modules/event/trip-event.analytics.js";

const T = TRIP_EVENT_TYPES;
const A = EVENT_ACTOR_TYPES;

const testTripEvents = async () => {
  let userId;
  let tripId;

  try {
    if (env.NODE_ENV !== "development") {
      throw new Error(
        "This script is for development only"
      );
    }

    await connectDB();

    await Promise.all([
      User.init(),
      Trip.init(),
      TripMember.init(),
      TripEvent.init(),
    ]);

    // Create temporary test user
    const user = await User.create({
      name: "Trip Event Test User",

      email:
        `event-${randomUUID()}@example.com`,

      passwordHash: await bcrypt.hash(
        "TestPassword@123",
        12
      ),
    });

    userId = user._id;

    // Create temporary trip
    const trip = await Trip.create({
      title: "Trip Event Test Trip",
      destination: "goa",

      anchorLocation: {
        type: "Point",
        coordinates: [73.8567, 15.4909],
      },

      startDate: new Date(
        "2030-01-10T00:00:00+05:30"
      ),

      endDate: new Date(
        "2030-01-13T23:59:59+05:30"
      ),

      createdBy: userId,
      leaderUserId: userId,

      totalBudgetMinor: 2000000,
    });

    tripId = trip._id;

    await TripMember.create({
      tripId,
      userId,
      role: TRIP_ROLES.LEADER,
    });

    assert.equal(trip.eventSequence, 0);

    const record = (
      eventType,
      payload = {},
      eventId = randomUUID(),
      actorType = A.USER
    ) => {
      return recordTripEvent({
        tripId: String(tripId),
        eventId,
        eventType,
        actorType,

        actorUserId:
          actorType === A.USER
            ? String(userId)
            : null,

        payload,
      });
    };

    // 1. Event creation
    const createdEventId = randomUUID();

    const first = await record(
      T.TRIP_CREATED,
      {
        destination: "goa",
      },
      createdEventId
    );

    assert.equal(first.duplicate, false);
    assert.equal(first.event.sequence, 1);
    assert.equal(first.event.category, "trip");

    assert.equal(
      first.event.requestHash,
      undefined
    );

    logger.info(
      "Event creation test passed"
    );

    // 2. Sequential event recording
    const second = await record(
      T.MEMBER_JOINED,
      {
        userId: String(userId),
      }
    );

    assert.equal(second.event.sequence, 2);

    logger.info(
      "Sequential event test passed"
    );

    // 3. Idempotent retry
    const duplicate = await record(
      T.TRIP_CREATED,
      {
        destination: "goa",
      },
      createdEventId
    );

    assert.equal(duplicate.duplicate, true);

    assert.equal(
      String(duplicate.event._id),
      String(first.event._id)
    );

    assert.equal(
      duplicate.event.sequence,
      1
    );

    const afterDuplicate =
      await Trip.findById(tripId).lean();

    assert.equal(
      afterDuplicate.eventSequence,
      2
    );

    logger.info(
      "Idempotent retry test passed"
    );

    // 4. Conflicting event ID
    await assert.rejects(
      () =>
        record(
          T.TRIP_CREATED,
          {
            destination: "mumbai",
          },
          createdEventId
        ),

      (error) =>
        error.statusCode === 409 &&
        error.code ===
          "EVENT_IDEMPOTENCY_CONFLICT"
    );

    logger.info(
      "Idempotency conflict test passed"
    );

    // 5. Concurrent unique events
    const concurrentResults =
      await Promise.all(
        Array.from(
          { length: 10 },

          () =>
            record(
              T.AI_QUESTION_ASKED,
              {
                questionId: randomUUID(),
              }
            )
        )
      );

    const sequences =
      concurrentResults
        .map((result) => result.event.sequence)
        .sort((a, b) => a - b);

    assert.deepEqual(
      sequences,
      [3, 4, 5, 6, 7, 8, 9, 10, 11, 12]
    );

    assert.equal(
      new Set(sequences).size,
      10
    );

    logger.info(
      "Concurrent sequence allocation test passed"
    );

    // 6. Concurrent duplicate events
    const duplicateEventId = randomUUID();

    const duplicateQuestionId = randomUUID();

    const concurrentDuplicates =
      await Promise.all(
        Array.from(
          { length: 5 },

          () =>
            record(
              T.AI_QUESTION_ASKED,
              {
                questionId: duplicateQuestionId,
              },
              duplicateEventId
            )
        )
      );

    assert.equal(
      concurrentDuplicates.filter(
        (result) => !result.duplicate
      ).length,
      1
    );

    assert.equal(
      new Set(
        concurrentDuplicates.map(
          (result) =>
            String(result.event._id)
        )
      ).size,
      1
    );

    assert.equal(
      concurrentDuplicates[0].event.sequence,
      13
    );

    logger.info(
      "Concurrent duplicate event test passed"
    );

    // 7. Transaction rollback
    const rollbackEventId = randomUUID();

    const session =
      await mongoose.startSession();

    try {
      await assert.rejects(
        () =>
          session.withTransaction(
            async () => {
              await recordTripEvent(
                {
                  tripId: String(tripId),

                  eventId: rollbackEventId,

                  eventType: T.ROOM_LOCKED,

                  actorType: A.USER,

                  actorUserId: String(userId),

                  payload: {},
                },

                session
              );

              throw new Error(
                "Intentional rollback"
              );
            }
          ),

        /Intentional rollback/
      );
    } finally {
      await session.endSession();
    }

    const rolledBackEvent =
      await TripEvent.findOne({
        tripId,
        eventId: rollbackEventId,
      });

    assert.equal(rolledBackEvent, null);

    const afterRollback =
      await Trip.findById(tripId).lean();

    assert.equal(
      afterRollback.eventSequence,
      13
    );

    logger.info(
      "Transaction rollback test passed"
    );

    // 8. Invalid event payload
    await assert.rejects(
      () =>
        record(
          T.TRIP_CREATED,
          {
            destination: "goa",

            passwordHash:
              "sensitive-data-must-not-be-logged",
          }
        ),

      (error) =>
        error.statusCode === 400
    );

    logger.info(
      "Event payload validation test passed"
    );

    // 9. Invalid actor
    await assert.rejects(
      () =>
        recordTripEvent({
          tripId: String(tripId),

          eventId: randomUUID(),

          eventType: T.ROOM_LOCKED,

          actorType: A.USER,

          actorUserId: null,

          payload: {},
        }),

      (error) =>
        error.statusCode === 400
    );

    logger.info(
      "Event actor validation test passed"
    );

    // 10. Unknown trip
    await assert.rejects(
      () =>
        recordTripEvent({
          tripId: String(
            new mongoose.Types.ObjectId()
          ),

          eventId: randomUUID(),

          eventType: T.ROOM_LOCKED,

          actorType: A.USER,

          actorUserId: String(userId),

          payload: {},
        }),

      (error) =>
        error.statusCode === 404
    );

    logger.info(
      "Unknown trip validation test passed"
    );

    // 11. Cursor pagination
    const allEvents = [];

    let cursor = 0;
    let hasMore = true;

    while (hasMore) {
      const page =
        await getTripEventHistory({
          tripId,

          input: {
            afterSequence: cursor,
            limit: 4,
          },
        });

      allEvents.push(...page.items);

      cursor = page.pagination.nextCursor;

      hasMore = page.pagination.hasMore;
    }

    assert.equal(allEvents.length, 13);

    assert.deepEqual(
      allEvents.map(
        (event) => event.sequence
      ),

      Array.from(
        { length: 13 },
        (_, index) => index + 1
      )
    );

    assert.ok(
      allEvents.every(
        (event) =>
          event.requestHash === undefined
      )
    );

    logger.info(
      "Cursor pagination test passed"
    );

    // 12. Category filtering
    const aiEvents =
      await getTripEventHistory({
        tripId,

        input: {
          category: "ai",
          limit: 50,
        },
      });

    assert.equal(
      aiEvents.items.length,
      11
    );

    assert.ok(
      aiEvents.items.every(
        (event) =>
          event.category === "ai"
      )
    );

    logger.info(
      "Category filtering test passed"
    );

    // 13. Create analytics events
    await record(
      T.CONFLICT_DETECTED,
      {
        conflictId: "conflict-1",
        conflictType: "overlap",
        itemIds: [],
      },
      randomUUID(),
      A.SYSTEM
    );

    await record(
      T.CONFLICT_DETECTED,
      {
        conflictId: "conflict-2",
        conflictType: "budgetBreach",
        itemIds: [],
      },
      randomUUID(),
      A.SYSTEM
    );

    await record(
      T.CONFLICT_RESOLVED,
      {
        conflictId: "conflict-1",
        resolutionType: "vote",
      },
      randomUUID(),
      A.SYSTEM
    );

    // Repeated resolution for the same conflict
    // must not inflate the unique conflict count.
    await record(
      T.CONFLICT_RESOLVED,
      {
        conflictId: "conflict-1",
        resolutionType: "vote",
      },
      randomUUID(),
      A.SYSTEM
    );

    await record(
      T.PRESENCE_PEAK_UPDATED,
      {
        concurrentParticipants: 5,
      },
      randomUUID(),
      A.SYSTEM
    );

    await record(
      T.PRESENCE_PEAK_UPDATED,
      {
        concurrentParticipants: 8,
      },
      randomUUID(),
      A.SYSTEM
    );

    await record(
      T.TRIP_FINALIZED,
      {
        finalBudgetMinor: 1850000,
        boardVersion: 0,
      }
    );

    const analytics =
      await getTripAnalytics({
        tripId,
      });

    assert.equal(
      analytics.aiQuestionsAsked,
      11
    );

    assert.equal(
      analytics.conflictsFlagged,
      2
    );

    assert.equal(
      analytics.conflictsResolved,
      1
    );

    assert.equal(
      analytics.unresolvedConflicts,
      1
    );

    assert.equal(
      analytics.conflictResolutionRate,
      0.5
    );

    assert.equal(
      analytics.peakConcurrentParticipants,
      8
    );

    assert.equal(
      analytics.finalBudgetMinor,
      1850000
    );

    assert.equal(
      analytics.totalEvents,
      20
    );

    assert.ok(
      analytics.planningDurationSeconds >= 0
    );

    logger.info(
      "Trip analytics test passed"
    );

    // 14. Final sequence integrity
    const finalTrip =
      await Trip.findById(tripId).lean();

    const persistedEvents =
      await TripEvent.find({
        tripId,
      })
        .sort({
          sequence: 1,
        })
        .lean();

    assert.equal(
      finalTrip.eventSequence,
      persistedEvents.length
    );

    assert.deepEqual(
      persistedEvents.map(
        (event) => event.sequence
      ),

      Array.from(
        { length: 20 },
        (_, index) => index + 1
      )
    );

    // Audit events must not change board version.
    assert.equal(
      finalTrip.boardVersion,
      0
    );

    logger.info(
      "Final sequence integrity test passed"
    );

    logger.info(
      { analytics },
      "Trip analytics results"
    );

    logger.info(
      "All trip event smoke tests passed"
    );
  } catch (error) {
    logger.error(
      { err: error },
      "Trip event module test failed"
    );

    process.exitCode = 1;
  } finally {
    try {
      if (tripId) {
        await TripEvent.deleteMany({
          tripId,
        });

        await TripMember.deleteMany({
          tripId,
        });

        await Trip.deleteOne({
          _id: tripId,
        });
      }

      if (userId) {
        await User.deleteOne({
          _id: userId,
        });
      }
    } finally {
      await disconnectDB();
    }
  }
};

await testTripEvents();