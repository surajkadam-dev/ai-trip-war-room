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

import { Interaction } from
  "../src/modules/recommendation/interaction.model.js";

import {
  TRIP_ROLES,
} from "../src/constants/roles.js";

import {
  TRIP_STATUS,
} from "../src/constants/trip.constants.js";

import {
  recordInteraction,
  recordInternalInteraction,
} from "../src/modules/recommendation/interaction.service.js";

import {
  getPersonalizedRecommendations,
} from "../src/modules/recommendation/recommendation.engine.js";

import {
  cosineSimilarity,
  buildVenuePreferences,
  calculatePrecisionAtK,
} from "../src/modules/recommendation/recommendation.utils.js";

const testInteractions = async () => {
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
      Interaction.init(),
    ]);

    const venues = await Venue.find({
      venueId: {
        $in: [
          "goa_venue_001",
          "goa_venue_002",
          "goa_venue_006",
        ],
      },
    }).lean();

    assert.equal(
      venues.length,
      3,
      "Run npm run seed:venues first"
    );

    const gardenBistro = venues.find(
      (venue) =>
        venue.venueId === "goa_venue_001"
    );

    const coastalKitchen = venues.find(
      (venue) =>
        venue.venueId === "goa_venue_002"
    );

    const beachAdventure = venues.find(
      (venue) =>
        venue.venueId === "goa_venue_006"
    );

    const passwordHash = await bcrypt.hash(
      "TestPassword@123",
      12
    );

    const users = [];

    for (let i = 0; i < 4; i++) {
      const user = await User.create({
        name: `Recommendation Test User ${i}`,

        email:
          `interaction-${randomUUID()}@example.com`,

        passwordHash,
      });

      users.push(user);
      userIds.push(user._id);
    }

    const [
      leader,
      planner,
      coldStartUser,
      outsider,
    ] = users;

    const trip = await Trip.create({
      title: "Recommendation Test Trip",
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
      {
        tripId,
        userId: coldStartUser._id,
        role: TRIP_ROLES.PLANNER,
      },
    ]);

    const record = async (
      user,
      venue,
      interactionType,
      eventId = randomUUID()
    ) => {
      return recordInteraction({
        tripId,
        actorUserId: user._id,

        input: {
          venueId: String(venue._id),
          interactionType,
          eventId,
        },
      });
    };

    // 1. Interaction creation
    const eventId = randomUUID();

    const liked = await record(
      leader,
      gardenBistro,
      "like",
      eventId
    );

    assert.equal(liked.duplicate, false);
    assert.equal(liked.interaction.liked, true);

    assert.equal(
      liked.interaction.destination,
      "goa"
    );

    logger.info(
      "Interaction creation test passed"
    );

    // 2. Duplicate event protection
    const duplicate = await record(
      leader,
      gardenBistro,
      "like",
      eventId
    );

    assert.equal(duplicate.duplicate, true);

    assert.equal(
      String(duplicate.interaction._id),
      String(liked.interaction._id)
    );

    logger.info(
      "Interaction idempotency test passed"
    );

    // 3. Idempotency conflict
    await assert.rejects(
      () =>
        record(
          leader,
          coastalKitchen,
          "like",
          eventId
        ),

      (error) =>
        error.code ===
        "INTERACTION_IDEMPOTENCY_CONFLICT"
    );

    logger.info(
      "Idempotency conflict test passed"
    );

    // 4. Concurrent duplicate protection
    const concurrentId = randomUUID();

    const concurrent = await Promise.all([
      record(
        leader,
        gardenBistro,
        "view",
        concurrentId
      ),

      record(
        leader,
        gardenBistro,
        "view",
        concurrentId
      ),
    ]);

    assert.equal(
      concurrent.filter(
        (item) => !item.duplicate
      ).length,
      1
    );

    logger.info(
      "Concurrent interaction test passed"
    );

    // 5. Unauthorized user
    await assert.rejects(
      () =>
        record(
          outsider,
          gardenBistro,
          "like"
        ),

      (error) => error.statusCode === 403
    );

    logger.info(
      "Interaction authorization test passed"
    );

    // 6. Client cannot fake completed activity
    await assert.rejects(
      () =>
        record(
          leader,
          gardenBistro,
          "complete"
        ),

      (error) => error.statusCode === 400
    );

    logger.info(
      "Client event protection test passed"
    );

    // 7. Trusted internal interaction
    const pinned =
      await recordInternalInteraction({
        tripId,
        actorUserId: leader._id,

        input: {
          venueId: String(gardenBistro._id),
          interactionType: "pin",
          eventId: `pin:${randomUUID()}`,
        },
      });

    assert.equal(
      pinned.interaction.source,
      "itinerary"
    );

    assert.equal(
      pinned.interaction.liked,
      null
    );

    logger.info(
      "Internal interaction test passed"
    );

    // 8. Completion requires completed trip
    await assert.rejects(
      () =>
        recordInternalInteraction({
          tripId,
          actorUserId: leader._id,

          input: {
            venueId: String(gardenBistro._id),
            interactionType: "complete",
            eventId: `complete:${randomUUID()}`,
          },
        }),

      (error) => error.statusCode === 409
    );

    logger.info(
      "Completion validation test passed"
    );

    // 9. Cold-start recommendation
    const coldStart =
      await getPersonalizedRecommendations({
        actorUserId: coldStartUser._id,

        input: {
          destination: "goa",
          limit: 5,
        },
      });

    assert.equal(
      coldStart.metadata.coldStart,
      true
    );

    assert.ok(
      coldStart.recommendations.length > 0
    );

    assert.equal(
      coldStart.metadata.strategy,
      "content_based"
    );

    logger.info(
      "Cold-start recommendation test passed"
    );

    // 10. Create similar user behaviour
    await record(
      planner,
      gardenBistro,
      "like"
    );

    await record(
      planner,
      beachAdventure,
      "like"
    );

    const hybrid =
      await getPersonalizedRecommendations({
        actorUserId: leader._id,

        input: {
          destination: "goa",
          limit: 5,
        },
      });

    assert.equal(
      hybrid.metadata.strategy,
      "hybrid"
    );

    assert.ok(
      hybrid.metadata.similarUserCount >= 1
    );

    assert.ok(
      hybrid.recommendations.length <= 5
    );

    for (let i = 1;
      i < hybrid.recommendations.length;
      i++
    ) {
      assert.ok(
        hybrid.recommendations[i - 1].score >=
        hybrid.recommendations[i].score
      );
    }

    logger.info(
      "Hybrid recommendation test passed"
    );

    // 11. Disliked venue exclusion
    await record(
      leader,
      coastalKitchen,
      "dislike"
    );

    const afterDislike =
      await getPersonalizedRecommendations({
        actorUserId: leader._id,

        input: {
          destination: "goa",
          limit: 20,
        },
      });

    assert.equal(
      afterDislike.recommendations.some(
        (item) =>
          String(item.venue._id) ===
          String(coastalKitchen._id)
      ),
      false
    );

    logger.info(
      "Disliked venue exclusion test passed"
    );

    // 12. Latest explicit feedback wins
    const now = new Date();

    const preferences =
      buildVenuePreferences([
        {
          venueId: gardenBistro._id,
          interactionType: "like",
          category: "dinner",
          destination: "goa",
          createdAt: new Date(
            now.getTime() - 1000
          ),
        },
        {
          venueId: gardenBistro._id,
          interactionType: "dislike",
          category: "dinner",
          destination: "goa",
          createdAt: now,
        },
      ], now);

    assert.equal(
      preferences.get(
        String(gardenBistro._id)
      ).explicitFeedback,
      "dislike"
    );

    assert.equal(
      preferences.get(
        String(gardenBistro._id)
      ).score,
      0
    );

    logger.info(
      "Latest feedback test passed"
    );

    // 13. Repeated views cannot inflate scores
    const repeatedViews =
      buildVenuePreferences(
        Array.from({ length: 100 }, () => ({
          venueId: gardenBistro._id,
          interactionType: "view",
          category: "dinner",
          destination: "goa",
          createdAt: now,
        })),
        now
      );

    assert.equal(
      repeatedViews.get(
        String(gardenBistro._id)
      ).score,
      1
    );

    logger.info(
      "Repeated behaviour protection passed"
    );

    // 14. Cosine similarity
    const vectorA = new Map([
      ["venue1", 1],
      ["venue2", 1],
    ]);

    const vectorB = new Map([
      ["venue1", 1],
      ["venue2", 1],
      ["venue3", 1],
    ]);

    const similarity = cosineSimilarity(
      vectorA,
      vectorB
    );

    assert.ok(
      Math.abs(
        similarity - Math.sqrt(2 / 3)
      ) < 0.000001
    );

    assert.equal(
      cosineSimilarity(
        vectorA,
        new Map()
      ),
      0
    );

    logger.info(
      "Cosine similarity test passed"
    );

    // 15. Co-travel tracking
    await Trip.updateOne(
      {
        _id: tripId,
      },
      {
        $set: {
          status: TRIP_STATUS.COMPLETED,
        },
      }
    );

    const completed =
      await recordInternalInteraction({
        tripId,
        actorUserId: leader._id,

        input: {
          venueId: String(gardenBistro._id),
          interactionType: "complete",

          eventId:
            `complete:${tripId}:${gardenBistro._id}`,
        },
      });

    assert.equal(
      completed.interaction.coTraveledWith.length,
      2
    );

    assert.equal(
      completed.interaction.coTraveledWith
        .map(String)
        .includes(String(leader._id)),
      false
    );

    logger.info(
      "Co-traveler tracking test passed"
    );

    // 16. Precision@5 calculation
    const precision = calculatePrecisionAtK({
      recommendedIds: [
        "v1", "v2", "v3", "v4", "v5",
      ],

      relevantIds: [
        "v1", "v3", "v5",
      ],

      k: 5,
    });

    assert.equal(precision, 0.6);

    logger.info(
      "Precision@5 metric test passed"
    );

    logger.info(
      {
        strategy: hybrid.metadata.strategy,
        similarUsers:
          hybrid.metadata.similarUserCount,

        recommendations:
          hybrid.recommendations.map(
            (item) => ({
              venue: item.venue.name,
              score: item.score,
            })
          ),
      },
      "Recommendation results"
    );

    logger.info(
      "All interaction smoke tests passed"
    );
  } catch (error) {
    logger.error(
      { err: error },
      "Interaction module test failed"
    );

    process.exitCode = 1;
  } finally {
    try {
      if (tripId) {
        await Interaction.deleteMany({
          tripId,
        });

        await TripMember.deleteMany({
          tripId,
        });

        await Trip.deleteOne({
          _id: tripId,
        });
      }

      if (userIds.length > 0) {
        await User.deleteMany({
          _id: {
            $in: userIds,
          },
        });
      }
    } finally {
      await disconnectDB();
    }
  }
};

await testInteractions();