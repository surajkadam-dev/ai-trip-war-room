import assert from "node:assert/strict";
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

import { Venue } from
  "../src/modules/venue/venue.model.js";

import { ItineraryItem } from
  "../src/modules/itinerary/itinerary.model.js";

import {
  createItineraryItem,
  findItineraryByTripId,
  moveItineraryItem,
  updateItineraryStage,
  softDeleteItineraryItem,
} from "../src/modules/itinerary/itinerary.repository.js";

import {
  getNextItineraryStage,
} from "../src/modules/itinerary/itinerary.state-machine.js";

import {
  moveItineraryItemSchema,
} from "../src/modules/itinerary/itinerary.validation.js";

import {
  ITINERARY_STAGE,
  ITINERARY_ACTION,
} from "../src/constants/itinerary.constants.js";

import {
  TRIP_ROLES,
} from "../src/constants/roles.js";

const testItinerary = async () => {
  const userIds = [];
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
      Venue.init(),
      ItineraryItem.init(),
    ]);

    // Create temporary users
    const passwordHash = await bcrypt.hash(
      "TestPassword@123",
      12
    );

    const leader = await User.create({
      name: "Itinerary Leader",
      email: `leader-${randomUUID()}@example.com`,
      passwordHash,
    });

    userIds.push(leader._id);

    const planner = await User.create({
      name: "Itinerary Planner",
      email: `planner-${randomUUID()}@example.com`,
      passwordHash,
    });

    userIds.push(planner._id);

    // Create temporary trip
    const startDate = new Date(
      "2030-01-10T00:00:00+05:30"
    );

    const endDate = new Date(
      "2030-01-13T23:59:59+05:30"
    );

    const trip = await Trip.create({
      title: "Itinerary Test Trip",
      destination: "goa",

      anchorLocation: {
        type: "Point",
        coordinates: [73.8567, 15.4909],
      },

      startDate,
      endDate,

      createdBy: leader._id,
      leaderUserId: leader._id,

      totalBudgetMinor: 2000000,
    });

    tripId = trip._id;

    await TripMember.create([
      {
        tripId,
        userId: leader._id,
        role: TRIP_ROLES.LEADER,
      },
      {
        tripId,
        userId: planner._id,
        role: TRIP_ROLES.PLANNER,
      },
    ]);

    // Retrieve an existing seeded venue
    const venue = await Venue.findOne({
      venueId: "goa_venue_001",
      status: "active",
    });

    assert.ok(
      venue,
      "Run npm run seed:venues first"
    );

    // Create itinerary item
    const item = await createItineraryItem({
      tripId,
      venueId: venue._id,

      venueSnapshot: {
        datasetVenueId: venue.venueId,
        name: venue.name,
        category: venue.category,

        pricePerPersonMinor:
          venue.pricePerPersonMinor,

        priceUnit: venue.priceUnit,
        currency: venue.currency,
      },

      dayIndex: 0,

      startTime: new Date(
        "2030-01-10T19:00:00+05:30"
      ),

      endTime: new Date(
        "2030-01-10T20:00:00+05:30"
      ),

      pinnedByUserId: leader._id,

      lastModifiedByUserId: leader._id,

      attendeeIds: [
        leader._id,
        planner._id,
      ],
    });

    assert.equal(
      item.lifecycleStage,
      ITINERARY_STAGE.DRAFTING
    );

    assert.equal(item.positionVersion, 0);

    logger.info("Itinerary creation test passed");

    // Test invalid time slot validation
    const invalidMove =
      moveItineraryItemSchema.safeParse({
        dayIndex: 0,
        startTime: "2030-01-10T20:00:00+05:30",
        endTime: "2030-01-10T19:00:00+05:30",
        expectedVersion: 0,
      });

    assert.equal(invalidMove.success, false);

    logger.info("Time slot validation passed");

    // Test simultaneous updates
    const [resultA, resultB] = await Promise.all([
      moveItineraryItem({
        tripId,
        itemId: item._id,
        expectedVersion: 0,
        dayIndex: 0,

        startTime: new Date(
          "2030-01-10T18:00:00+05:30"
        ),

        endTime: new Date(
          "2030-01-10T19:00:00+05:30"
        ),

        actorUserId: leader._id,
      }),

      moveItineraryItem({
        tripId,
        itemId: item._id,
        expectedVersion: 0,
        dayIndex: 1,

        startTime: new Date(
          "2030-01-11T20:00:00+05:30"
        ),

        endTime: new Date(
          "2030-01-11T21:00:00+05:30"
        ),

        actorUserId: planner._id,
      }),
    ]);

    const successfulUpdates =
      [resultA, resultB].filter(Boolean);

    assert.equal(successfulUpdates.length, 1);

    const winner = successfulUpdates[0];

    assert.equal(winner.positionVersion, 1);

    logger.info(
      "Concurrent update protection passed"
    );

    logger.info(
      {
        winner: resultA ? "Leader" : "Planner",
        positionVersion: winner.positionVersion,
      },
      "Concurrent update result"
    );

    // Test unauthorized planner lock
    assert.throws(
      () =>
        getNextItineraryStage({
          currentStage: ITINERARY_STAGE.DRAFTING,
          action: ITINERARY_ACTION.LOCK,
          actorRole: TRIP_ROLES.PLANNER,
        }),

      (error) => error.statusCode === 403
    );

    logger.info("Leader permission test passed");

    // Open contested-slot vote
    const votingStage = getNextItineraryStage({
      currentStage: ITINERARY_STAGE.DRAFTING,
      action: ITINERARY_ACTION.OPEN_VOTE,
      actorRole: TRIP_ROLES.PLANNER,
    });

    const votingItem = await updateItineraryStage({
      tripId,
      itemId: item._id,
      expectedVersion: 1,
      currentStage: ITINERARY_STAGE.DRAFTING,
      nextStage: votingStage,
      actorUserId: planner._id,
    });

    assert.equal(
      votingItem.lifecycleStage,
      ITINERARY_STAGE.VOTING
    );

    assert.equal(votingItem.positionVersion, 2);

    logger.info("Voting transition test passed");

    // Test unauthorized vote resolution
    assert.throws(
      () =>
        getNextItineraryStage({
          currentStage: ITINERARY_STAGE.VOTING,
          action: ITINERARY_ACTION.RESOLVE_VOTE,
          actorRole: TRIP_ROLES.LEADER,
        }),

      (error) => error.statusCode === 403
    );

    // Simulate trusted voting engine resolution
    const lockedStage = getNextItineraryStage({
      currentStage: ITINERARY_STAGE.VOTING,
      action: ITINERARY_ACTION.RESOLVE_VOTE,
      isSystem: true,
    });

    const lockedItem = await updateItineraryStage({
      tripId,
      itemId: item._id,
      expectedVersion: 2,
      currentStage: ITINERARY_STAGE.VOTING,
      nextStage: lockedStage,
      actorUserId: leader._id,
    });

    assert.equal(
      lockedItem.lifecycleStage,
      ITINERARY_STAGE.LOCKED
    );

    assert.equal(lockedItem.positionVersion, 3);
    assert.ok(lockedItem.lockedAt);

    logger.info("Locked transition test passed");

    // Attempt to move locked activity
    const blockedMove = await moveItineraryItem({
      tripId,
      itemId: item._id,
      expectedVersion: 3,
      dayIndex: 2,

      startTime: new Date(
        "2030-01-12T18:00:00+05:30"
      ),

      endTime: new Date(
        "2030-01-12T19:00:00+05:30"
      ),

      actorUserId: planner._id,
    });

    assert.equal(blockedMove, null);

    logger.info("Locked item protection passed");

    // Leader override
    const draftingStage = getNextItineraryStage({
      currentStage: ITINERARY_STAGE.LOCKED,
      action: ITINERARY_ACTION.UNLOCK,
      actorRole: TRIP_ROLES.LEADER,
    });

    const unlockedItem =
      await updateItineraryStage({
        tripId,
        itemId: item._id,
        expectedVersion: 3,
        currentStage: ITINERARY_STAGE.LOCKED,
        nextStage: draftingStage,
        actorUserId: leader._id,
      });

    assert.equal(
      unlockedItem.lifecycleStage,
      ITINERARY_STAGE.DRAFTING
    );

    assert.equal(unlockedItem.positionVersion, 4);
    assert.equal(unlockedItem.lockedAt, null);

    logger.info("Leader override test passed");

    // Soft deletion
    const deletedItem =
      await softDeleteItineraryItem({
        tripId,
        itemId: item._id,
        expectedVersion: 4,
        actorUserId: leader._id,
      });

    assert.equal(deletedItem.isDeleted, true);
    assert.equal(deletedItem.positionVersion, 5);

    const board = await findItineraryByTripId(
      tripId
    );

    assert.equal(board.length, 0);

    logger.info("Soft deletion test passed");

    logger.info(
      "All itinerary smoke tests passed"
    );
  } catch (error) {
    logger.error(
      { err: error },
      "Itinerary module test failed"
    );

    process.exitCode = 1;
  } finally {
    try {
      if (tripId) {
        await ItineraryItem.deleteMany({ tripId });

        await TripMember.deleteMany({ tripId });

        await Trip.deleteOne({ _id: tripId });
      }

      if (userIds.length > 0) {
        await User.deleteMany({
          _id: { $in: userIds },
        });
      }
    } finally {
      await disconnectDB();
    }
  }
};

await testItinerary();