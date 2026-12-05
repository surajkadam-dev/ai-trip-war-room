import assert from "node:assert/strict";
import bcrypt from "bcryptjs";
import mongoose from "mongoose";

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

import { Vote } from
  "../src/modules/voting/vote.model.js";

import { ItemVote } from
  "../src/modules/voting/item-vote.model.js";

import {
  calculateVoteResult,
} from "../src/modules/voting/voting.engine.js";

import {
  openContestedVote,
  castVote,
  resolveContestedVote,
} from "../src/modules/voting/voting.service.js";

import {
  TRIP_ROLES,
} from "../src/constants/roles.js";

const testVoting = async () => {
  const userIds = [];
  let tripId;

  try {
    if (env.NODE_ENV !== "development") {
      throw new Error(
        "This script is for development only"
      );
    }

    // Pure winner-selection tests
    const options = [
      { _id: "option-a" },
      { _id: "option-b" },
    ];

    const tieResult = calculateVoteResult(
      options,
      [
        {
          userId: "user-1",
          optionId: "option-a",
        },
        {
          userId: "user-2",
          optionId: "option-b",
        },
      ]
    );

    assert.equal(tieResult.isTie, true);

    assert.equal(
      tieResult.winningOptionId,
      "option-a"
    );

    logger.info(
      "Deterministic tie-breaking test passed"
    );

    const emptyResult = calculateVoteResult(
      options,
      []
    );

    assert.equal(
      emptyResult.winningOptionId,
      null
    );

    logger.info("Zero-ballot test passed");

    await connectDB();

    await Promise.all([
      User.init(),
      Trip.init(),
      TripMember.init(),
      Venue.init(),
      ItineraryItem.init(),
      Vote.init(),
      ItemVote.init(),
    ]);

    // Create temporary users
    const passwordHash = await bcrypt.hash(
      "TestPassword@123",
      12
    );

    const users = [];

    for (let i = 0; i < 4; i++) {
      const user = await User.create({
        name: `Voting Test User ${i + 1}`,

        email:
          `voting-${randomUUID()}@example.com`,

        passwordHash,
      });

      users.push(user);
      userIds.push(user._id);
    }

    const [leader, plannerA, plannerB, viewer] =
      users;

    // Create temporary trip
    const trip = await Trip.create({
      title: "Voting Engine Test Trip",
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
        userId: plannerA._id,
        role: TRIP_ROLES.PLANNER,
      },
      {
        tripId,
        userId: plannerB._id,
        role: TRIP_ROLES.PLANNER,
      },
      {
        tripId,
        userId: viewer._id,
        role: TRIP_ROLES.VIEWER,
      },
    ]);

    // Retrieve seeded candidate venues
    const venues = await Venue.find({
      venueId: {
        $in: [
          "goa_venue_001",
          "goa_venue_002",
          "goa_venue_005",
        ],
      },

      status: "active",
    }).sort({
      venueId: 1,
    });

    assert.equal(
      venues.length,
      3,
      "Run npm run seed:venues first"
    );

    const initialVenue = venues[0];

    // Create itinerary activity
    const item = await ItineraryItem.create({
      tripId,

      venueId: initialVenue._id,

      venueSnapshot: {
        datasetVenueId: initialVenue.venueId,
        name: initialVenue.name,
        category: initialVenue.category,

        pricePerPersonMinor:
          initialVenue.pricePerPersonMinor,

        priceUnit: initialVenue.priceUnit,
        currency: initialVenue.currency,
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
        plannerA._id,
        plannerB._id,
      ],
    });

    // Open a voting session
    const openInput = {
      itineraryItemId: String(item._id),

      title: "Choose a dinner venue",

      candidateVenueIds: venues.map(
        (venue) => String(venue._id)
      ),

      durationSeconds: 60,

      expectedVersion: 0,
    };

    const opened = await openContestedVote({
      tripId,
      actorUserId: leader._id,
      input: openInput,
    });

    const vote = opened.vote;
    const voteId = vote._id;

    assert.equal(vote.status, "open");

    assert.equal(
      vote.eligibleVoterIds.length,
      3
    );

    assert.equal(
      opened.itineraryItem.lifecycleStage,
      "voting"
    );

    assert.equal(
      opened.itineraryItem.positionVersion,
      1
    );

    logger.info("Open vote test passed");

    // Prevent duplicate open votes
    await assert.rejects(
      () =>
        openContestedVote({
          tripId,
          actorUserId: leader._id,
          input: openInput,
        }),

      (error) =>
        error.code === "VOTE_ALREADY_OPEN"
    );

    logger.info(
      "Duplicate open vote protection passed"
    );

    const optionA = vote.options[0];
    const optionB = vote.options[1];

    // Viewer cannot cast ballots
    await assert.rejects(
      () =>
        castVote({
          tripId,
          voteId,
          actorUserId: viewer._id,

          input: {
            optionId: String(optionA._id),
          },
        }),

      (error) => error.statusCode === 403
    );

    logger.info(
      "Unauthorized voter protection passed"
    );

    // Reject an unknown option
    await assert.rejects(
      () =>
        castVote({
          tripId,
          voteId,
          actorUserId: leader._id,

          input: {
            optionId: String(
              new mongoose.Types.ObjectId()
            ),
          },
        }),

      (error) =>
        error.code === "INVALID_VOTE_OPTION"
    );

    logger.info("Invalid option test passed");

    // Concurrent duplicate voting attempts
    const concurrentResults =
      await Promise.allSettled([
        castVote({
          tripId,
          voteId,
          actorUserId: leader._id,

          input: {
            optionId: String(optionB._id),
          },
        }),

        castVote({
          tripId,
          voteId,
          actorUserId: leader._id,

          input: {
            optionId: String(optionB._id),
          },
        }),
      ]);

    assert.equal(
      concurrentResults.filter(
        (result) => result.status === "fulfilled"
      ).length,
      1
    );

    const rejectedResult =
      concurrentResults.find(
        (result) => result.status === "rejected"
      );

    assert.equal(
      rejectedResult.reason.code,
      "VOTE_ALREADY_CAST"
    );

    const afterDuplicate =
      await Vote.findById(voteId);

    assert.equal(
      afterDuplicate.ballotCount,
      1
    );

    logger.info(
      "Concurrent duplicate vote protection passed"
    );

    // Second participant votes for option B
    await castVote({
      tripId,
      voteId,
      actorUserId: plannerA._id,

      input: {
        optionId: String(optionB._id),
      },
    });

    // Third participant votes for option A
    await castVote({
      tripId,
      voteId,
      actorUserId: plannerB._id,

      input: {
        optionId: String(optionA._id),
      },
    });

    const ballotCount =
      await ItemVote.countDocuments({
        voteId,
      });

    assert.equal(ballotCount, 3);

    logger.info("Participant ballot test passed");

    // Prevent early resolution
    await assert.rejects(
      () =>
        resolveContestedVote({
          tripId,
          voteId,
        }),

      (error) =>
        error.code === "VOTE_DEADLINE_NOT_REACHED"
    );

    logger.info(
      "Early resolution protection passed"
    );

    // TEST ONLY:
    // Simulate an expired voting deadline.
    // Use the native collection to bypass
    // the immutable deadline schema field.
    await Vote.collection.updateOne(
      {
        _id: voteId,
      },
      {
        $set: {
          openedAt: new Date(
            Date.now() - 61000
          ),

          deadlineAt: new Date(
            Date.now() - 1000
          ),
        },
      }
    );

    // Reject ballots after deadline
    await assert.rejects(
      () =>
        castVote({
          tripId,
          voteId,
          actorUserId: plannerB._id,

          input: {
            optionId: String(optionA._id),
          },
        }),

      (error) =>
        error.code === "VOTE_EXPIRED"
    );

    logger.info(
      "Expired vote protection passed"
    );

    // Concurrent resolution attempts
    const resolutions = await Promise.all([
      resolveContestedVote({
        tripId,
        voteId,
      }),

      resolveContestedVote({
        tripId,
        voteId,
      }),
    ]);

    const finalized = resolutions.find(
      (result) => !result.alreadyFinalized
    );

    assert.ok(finalized);

    assert.equal(
      resolutions.filter(
        (result) => !result.alreadyFinalized
      ).length,
      1
    );

    assert.equal(
      finalized.vote.status,
      "resolved"
    );

    assert.equal(
      String(finalized.vote.winningOptionId),
      String(optionB._id)
    );

    assert.equal(
      finalized.itineraryItem.lifecycleStage,
      "locked"
    );

    assert.equal(
      finalized.itineraryItem.positionVersion,
      2
    );

    assert.equal(
      String(finalized.itineraryItem.venueId),
      String(optionB.venueId)
    );

    assert.equal(
      finalized.itineraryItem
        .venueSnapshot.pricePerPersonMinor,

      optionB.venueSnapshot.pricePerPersonMinor
    );

    logger.info("Vote resolution test passed");

    logger.info(
      "Winning venue replacement test passed"
    );

    logger.info(
      "Idempotent resolution test passed"
    );

    logger.info(
      {
        winner: optionB.label,

        totalVotes:
          finalized.vote.ballotCount,

        results:
          finalized.vote.results,

        lifecycleStage:
          finalized.itineraryItem.lifecycleStage,

        positionVersion:
          finalized.itineraryItem.positionVersion,
      },
      "Final voting result"
    );

    logger.info(
      "All voting smoke tests passed"
    );
  } catch (error) {
    logger.error(
      { err: error },
      "Voting module test failed"
    );

    process.exitCode = 1;
  } finally {
    try {
      if (tripId) {
        const votes = await Vote.find({
          tripId,
        }).select("_id");

        await ItemVote.deleteMany({
          voteId: {
            $in: votes.map(
              (vote) => vote._id
            ),
          },
        });

        await Vote.deleteMany({ tripId });

        await ItineraryItem.deleteMany({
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

await testVoting();