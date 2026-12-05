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

import { TRIP_ROLES } from
  "../src/constants/roles.js";

const testTripModels = async () => {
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
    ]);

    const passwordHash = await bcrypt.hash(
      "TestPassword@123",
      12
    );

    // Create temporary leader
    const leader = await User.create({
      name: "Test Leader",
      email: `leader-${randomUUID()}@example.com`,
      passwordHash,
    });

    userIds.push(leader._id);

    // Create temporary planner
    const planner = await User.create({
      name: "Test Planner",
      email: `planner-${randomUUID()}@example.com`,
      passwordHash,
    });

    userIds.push(planner._id);

    // Create temporary trip
    const startDate = new Date(
      Date.now() + 86400000
    );

    const endDate = new Date(
      Date.now() + 4 * 86400000
    );

    const trip = await Trip.create({
      title: "Goa Adventure Trip",

      description:
        "Development test for collaborative planning",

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

      currency: "INR",
    });

    tripId = trip._id;

    assert.equal(trip.status, "planning");

    assert.equal(trip.boardVersion, 0);

    assert.equal(
      trip.settings.searchRadiusKm,
      2
    );

    assert.equal(
      trip.settings.travelBufferMinutes,
      30
    );

    assert.equal(
      trip.inviteCode.length,
      10
    );

    logger.info("Trip creation test passed");

    // Create leader membership
    await TripMember.create({
      tripId,
      userId: leader._id,
      role: TRIP_ROLES.LEADER,
      budgetCeilingMinor: 1200000,
      budgetWeight: 2,
    });

    // Create planner membership
    await TripMember.create({
      tripId,
      userId: planner._id,
      role: TRIP_ROLES.PLANNER,
      budgetCeilingMinor: 800000,
      budgetWeight: 1,
    });

    const members = await TripMember.find({
      tripId,
      status: "active",
    }).populate("userId", "name email");

    assert.equal(members.length, 2);

    logger.info(
      "Trip membership test passed"
    );

    // Verify duplicate membership protection
    await assert.rejects(
      () =>
        TripMember.create({
          tripId,
          userId: planner._id,
          role: TRIP_ROLES.PLANNER,
        }),
      (error) => error.code === 11000
    );

    logger.info(
      "Duplicate membership protection passed"
    );

    // Verify single active leader constraint
    await assert.rejects(
      () =>
        TripMember.findOneAndUpdate(
          {
            tripId,
            userId: planner._id,
          },
          {
            $set: {
              role: TRIP_ROLES.LEADER,
            },
          },
          {
            returnDocument: "after",
            runValidators: true,
          }
        ),
      (error) => error.code === 11000
    );

    logger.info(
      "Single leader constraint test passed"
    );

    // Verify invalid date validation
    const invalidTrip = new Trip({
      title: "Invalid Date Trip",
      destination: "goa",

      anchorLocation: {
        type: "Point",
        coordinates: [73.8567, 15.4909],
      },

      startDate: endDate,
      endDate: startDate,

      createdBy: leader._id,
      leaderUserId: leader._id,

      totalBudgetMinor: 100000,
    });

    await assert.rejects(
      () => invalidTrip.validate(),
      (error) => error.name === "ValidationError"
    );

    logger.info(
      "Trip date validation test passed"
    );

    // Verify invitation code protection
    const savedTrip = await Trip.findById(
      tripId
    );

    assert.equal(
      savedTrip.inviteCode,
      undefined
    );

    assert.equal(
      trip.toJSON().inviteCode,
      undefined
    );

    logger.info(
      "Invitation code protection passed"
    );

    logger.info(
      {
        trip: savedTrip.toJSON(),
        participants: members.length,
      },
      "Trip details"
    );

    logger.info(
      "All trip model smoke tests passed"
    );
  } catch (error) {
    logger.error(
      { err: error },
      "Trip model test failed"
    );

    process.exitCode = 1;
  } finally {
    try {
      if (tripId) {
        await TripMember.deleteMany({
          tripId,
        });

        await Trip.deleteOne({
          _id: tripId,
        });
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

await testTripModels();