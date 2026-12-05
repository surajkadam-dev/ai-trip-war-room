import mongoose from "mongoose";

import { AppError } from "../../utils/app-error.js";

import {
  VOTE_TYPES,
  VOTE_STATUS,
  VOTE_ERROR_CODES,
} from "../../constants/voting.constants.js";

import {
  TRIP_STATUS,
  TRIP_MEMBER_STATUS,
} from "../../constants/trip.constants.js";

import {
  TRIP_ROLES,
} from "../../constants/roles.js";

import {
  USER_STATUS,
} from "../../constants/user.constants.js";

import {
  VENUE_STATUS,
} from "../../constants/venue.constants.js";

import {
  ITINERARY_STAGE,
  ITINERARY_ACTION,
} from "../../constants/itinerary.constants.js";

import { User } from "../user/user.model.js";
import { Trip } from "../trip/trip.model.js";

import {
  TripMember,
} from "../trip/trip.member.model.js";

import {
  Venue,
} from "../venue/venue.model.js";

import {
  ItineraryItem,
} from "../itinerary/itinerary.model.js";

import {
  getNextItineraryStage,
} from "../itinerary/itinerary.state-machine.js";

import {
  updateItineraryStage,
} from "../itinerary/itinerary.repository.js";

import {
  openContestedVoteSchema,
  castVoteSchema,
} from "./voting.validation.js";

import {
  createVote,
  findVoteById,
  findOpenVoteByItem,
  findParticipantBallot,
  reserveBallot,
  createBallot,
  findBallotsByVoteId,
  finalizeVote,
} from "./voting.repository.js";

import {
  calculateVoteResult,
} from "./voting.engine.js";

const VOTING_ROLES = [
  TRIP_ROLES.PLANNER,
  TRIP_ROLES.LEADER,
];

const transactionOptions = {
  readPreference: "primary",

  readConcern: {
    level: "snapshot",
  },

  writeConcern: {
    w: "majority",
  },
};

// Reusable transaction helper
const runTransaction = async (callback) => {
  const session = await mongoose.startSession();

  try {
    return await session.withTransaction(
      () => callback(session),
      transactionOptions
    );
  } finally {
    await session.endSession();
  }
};

// Convert Zod validation failures to AppError
const validateInput = (schema, input) => {
  const result = schema.safeParse(input);

  if (!result.success) {
    throw new AppError(
      "Invalid voting request",
      400,
      "VALIDATION_ERROR",
      result.error.issues
    );
  }

  return result.data;
};

// Check active trip membership
const requireVotingMember = async ({
  tripId,
  userId,
  session,
}) => {
  const member = await TripMember.findOne({
    tripId,
    userId,
    status: TRIP_MEMBER_STATUS.ACTIVE,

    role: {
      $in: VOTING_ROLES,
    },
  })
    .session(session)
    .lean();

  const user = await User.findOne({
    _id: userId,
    status: USER_STATUS.ACTIVE,
  })
    .select("_id")
    .session(session)
    .lean();

  if (!member || !user) {
    throw new AppError(
      "You are not eligible to participate in voting",
      403,
      VOTE_ERROR_CODES.NOT_ELIGIBLE
    );
  }

  return member;
};

// Generate trusted venue snapshot
const createVenueSnapshot = (venue) => ({
  datasetVenueId: venue.venueId,
  name: venue.name,
  category: venue.category,

  pricePerPersonMinor:
    venue.pricePerPersonMinor,

  priceUnit: venue.priceUnit,
  currency: venue.currency,
});

export const openContestedVote = async ({
  tripId,
  actorUserId,
  input,
}) => {
  const data = validateInput(
    openContestedVoteSchema,
    input
  );

  try {
    return await runTransaction(async (session) => {
      const member = await requireVotingMember({
        tripId,
        userId: actorUserId,
        session,
      });

      const trip = await Trip.findOne({
        _id: tripId,
        status: TRIP_STATUS.PLANNING,
      })
        .session(session)
        .lean();

      if (!trip) {
        throw new AppError(
          "Trip is not available for planning",
          409,
          "TRIP_NOT_PLANNING"
        );
      }

      if (trip.isRoomLocked) {
        throw new AppError(
          "Trip room is locked",
          409,
          "TRIP_ROOM_LOCKED"
        );
      }

      const item = await ItineraryItem.findOne({
        _id: data.itineraryItemId,
        tripId,
        isDeleted: false,
      })
        .session(session)
        .lean();

      if (!item) {
        throw new AppError(
          "Itinerary item not found",
          404,
          "ITINERARY_ITEM_NOT_FOUND"
        );
      }

      const existingVote =
        await findOpenVoteByItem(
          tripId,
          item._id,
          session
        );

      if (existingVote) {
        throw new AppError(
          "A vote is already open for this activity",
          409,
          VOTE_ERROR_CODES.ALREADY_OPEN
        );
      }

      if (
        item.positionVersion !== data.expectedVersion
      ) {
        throw new AppError(
          "Itinerary item has changed",
          409,
          VOTE_ERROR_CODES.ITEM_CONFLICT
        );
      }

      const nextStage = getNextItineraryStage({
        currentStage: item.lifecycleStage,
        action: ITINERARY_ACTION.OPEN_VOTE,
        actorRole: member.role,
      });

      // Retrieve trusted candidate venues
      const venues = await Venue.find({
        _id: {
          $in: data.candidateVenueIds,
        },

        destination: trip.destination,
        currency: trip.currency,
        status: VENUE_STATUS.ACTIVE,
      })
        .sort({
          venueId: 1,
        })
        .session(session)
        .lean();

      if (
        venues.length !== data.candidateVenueIds.length
      ) {
        throw new AppError(
          "One or more candidate venues are invalid",
          400,
          VOTE_ERROR_CODES.INVALID_CANDIDATES
        );
      }

      // Keep candidates comparable to current activity
      const incompatibleVenue = venues.some(
        (venue) =>
          venue.category !==
            item.venueSnapshot.category ||
          venue.priceUnit !==
            item.venueSnapshot.priceUnit
      );

      if (incompatibleVenue) {
        throw new AppError(
          "Candidate venues must have compatible categories and price units",
          400,
          VOTE_ERROR_CODES.INVALID_CANDIDATES
        );
      }

      // Capture eligible members
      const members = await TripMember.find({
        tripId,
        status: TRIP_MEMBER_STATUS.ACTIVE,

        role: {
          $in: VOTING_ROLES,
        },
      })
        .select("userId")
        .session(session)
        .lean();

      const eligibleUsers = await User.find({
        _id: {
          $in: members.map(
            (member) => member.userId
          ),
        },

        status: USER_STATUS.ACTIVE,
      })
        .select("_id")
        .session(session)
        .lean();

      const eligibleVoterIds =
        eligibleUsers.map((user) => user._id);

      if (eligibleVoterIds.length === 0) {
        throw new AppError(
          "No eligible voters found",
          409,
          VOTE_ERROR_CODES.NOT_ELIGIBLE
        );
      }

      // Move item into voting stage
      const updatedItem =
        await updateItineraryStage({
          tripId,
          itemId: item._id,

          expectedVersion:
            data.expectedVersion,

          currentStage:
            ITINERARY_STAGE.DRAFTING,

          nextStage,

          actorUserId,
          dbSession: session,
        });

      if (!updatedItem) {
        throw new AppError(
          "Itinerary item was modified concurrently",
          409,
          VOTE_ERROR_CODES.ITEM_CONFLICT
        );
      }

      const openedAt = new Date();

      const deadlineAt = new Date(
        openedAt.getTime() +
          data.durationSeconds * 1000
      );

      const vote = await createVote(
        {
          tripId,

          itineraryItemId: item._id,

          type: VOTE_TYPES.CONTESTED_SLOT,

          title: data.title,

          options: venues.map((venue) => ({
            label: venue.name,

            venueId: venue._id,

            venueSnapshot:
              createVenueSnapshot(venue),
          })),

          eligibleVoterIds,

          openedByUserId: actorUserId,

          openedAt,
          deadlineAt,

          itemVersionAtOpen:
            updatedItem.positionVersion,
        },
        session
      );

      return {
        vote: vote.toJSON(),
        itineraryItem: updatedItem,
      };
    });
  } catch (error) {
    if (error.code === 11000) {
      throw new AppError(
        "A vote is already open for this activity",
        409,
        VOTE_ERROR_CODES.ALREADY_OPEN
      );
    }

    throw error;
  }
};

export const castVote = async ({
  tripId,
  voteId,
  actorUserId,
  input,
}) => {
  const data = validateInput(
    castVoteSchema,
    input
  );

  try {
    return await runTransaction(async (session) => {
      await requireVotingMember({
        tripId,
        userId: actorUserId,
        session,
      });

      const vote = await findVoteById(
        tripId,
        voteId,
        session
      );

      if (!vote) {
        throw new AppError(
          "Voting session not found",
          404,
          VOTE_ERROR_CODES.NOT_FOUND
        );
      }

      if (vote.status !== VOTE_STATUS.OPEN) {
        throw new AppError(
          "Voting session is closed",
          409,
          VOTE_ERROR_CODES.CLOSED
        );
      }

      const now = new Date();

      if (now >= vote.deadlineAt) {
        throw new AppError(
          "Voting deadline has passed",
          409,
          VOTE_ERROR_CODES.EXPIRED
        );
      }

      const isEligible =
        vote.eligibleVoterIds.some(
          (id) =>
            String(id) === String(actorUserId)
        );

      if (!isEligible) {
        throw new AppError(
          "You are not an eligible voter",
          403,
          VOTE_ERROR_CODES.NOT_ELIGIBLE
        );
      }

      const option = vote.options.find(
        (option) =>
          String(option._id) ===
          data.optionId.toLowerCase()
      );

      if (!option) {
        throw new AppError(
          "Invalid voting option",
          400,
          VOTE_ERROR_CODES.INVALID_OPTION
        );
      }

      const existingBallot =
        await findParticipantBallot(
          voteId,
          actorUserId,
          session
        );

      if (existingBallot) {
        throw new AppError(
          "You have already voted",
          409,
          VOTE_ERROR_CODES.ALREADY_CAST
        );
      }

      // Refresh time immediately before reservation
      const castAt = new Date();

      const updatedVote = await reserveBallot({
        voteId,
        tripId,
        userId: actorUserId,
        optionId: option._id,
        now: castAt,
        dbSession: session,
      });

      if (!updatedVote) {
        throw new AppError(
          "Voting session is no longer accepting ballots",
          409,
          VOTE_ERROR_CODES.CLOSED
        );
      }

      const ballot = await createBallot(
        {
          voteId,
          userId: actorUserId,
          optionId: option._id,
          castAt,
        },
        session
      );

      return {
        ballot: ballot.toJSON(),

        voteId: updatedVote._id,

        ballotCount:
          updatedVote.ballotCount,

        eligibleVoterCount:
          updatedVote.eligibleVoterIds.length,

        deadlineAt:
          updatedVote.deadlineAt,
      };
    });
  } catch (error) {
    if (error.code === 11000) {
      throw new AppError(
        "You have already voted",
        409,
        VOTE_ERROR_CODES.ALREADY_CAST
      );
    }

    throw error;
  }
};

// Internal system operation only
export const resolveContestedVote = async ({
  tripId,
  voteId,
}) => {
  return runTransaction(async (session) => {
    const vote = await findVoteById(
      tripId,
      voteId,
      session
    );

    if (!vote) {
      throw new AppError(
        "Voting session not found",
        404,
        VOTE_ERROR_CODES.NOT_FOUND
      );
    }

    if (vote.type !== VOTE_TYPES.CONTESTED_SLOT) {
      throw new AppError(
        "Invalid voting session type",
        400,
        "INVALID_VOTE_TYPE"
      );
    }

    // Idempotent resolution
    if (vote.status !== VOTE_STATUS.OPEN) {
      return {
        vote,
        alreadyFinalized: true,
      };
    }

    const now = new Date();

    if (now < vote.deadlineAt) {
      throw new AppError(
        "Voting deadline has not been reached",
        409,
        VOTE_ERROR_CODES.DEADLINE_NOT_REACHED
      );
    }

    const item = await ItineraryItem.findOne({
      _id: vote.itineraryItemId,
      tripId,
      isDeleted: false,
    })
      .session(session)
      .lean();

    if (
      !item ||
      item.lifecycleStage !== ITINERARY_STAGE.VOTING ||
      item.positionVersion !== vote.itemVersionAtOpen
    ) {
      throw new AppError(
        "Itinerary item changed during voting",
        409,
        VOTE_ERROR_CODES.ITEM_CONFLICT
      );
    }

    const ballots = await findBallotsByVoteId(
      voteId,
      session
    );

    if (ballots.length !== vote.ballotCount) {
      throw new AppError(
        "Voting data consistency check failed",
        500,
        "VOTE_COUNT_MISMATCH"
      );
    }

    const result = calculateVoteResult(
      vote.options,
      ballots
    );

    const winningOption = vote.options.find(
      (option) =>
        String(option._id) ===
        result.winningOptionId
    );

    const hasWinner = Boolean(winningOption);

    let nextStage;

    if (hasWinner) {
      nextStage = getNextItineraryStage({
        currentStage: item.lifecycleStage,
        action: ITINERARY_ACTION.RESOLVE_VOTE,
        isSystem: true,
      });
    } else {
      // Trusted system cancellation: no ballots
      nextStage = ITINERARY_STAGE.DRAFTING;
    }

    const itemUpdates = {
      lifecycleStage: nextStage,

      lockedAt: hasWinner ? now : null,

      // Null indicates an automatic system lock
      lockedByUserId: null,
    };

    if (hasWinner) {
      itemUpdates.venueId =
        winningOption.venueId;

      itemUpdates.venueSnapshot =
        winningOption.venueSnapshot;
    }

    const finalizedVote = await finalizeVote({
      voteId,
      tripId,
      now,

      expectedBallotCount:
        vote.ballotCount,

      result,
      dbSession: session,
    });

    if (!finalizedVote) {
      throw new AppError(
        "Voting session changed during resolution",
        409,
        VOTE_ERROR_CODES.ITEM_CONFLICT
      );
    }

    const updatedItem =
      await ItineraryItem.findOneAndUpdate(
        {
          _id: item._id,
          tripId,
          isDeleted: false,

          lifecycleStage:
            ITINERARY_STAGE.VOTING,

          positionVersion:
            vote.itemVersionAtOpen,
        },
        {
          $set: itemUpdates,

          $inc: {
            positionVersion: 1,
          },
        },
        {
          returnDocument: "after",
          runValidators: true,
          session,
        }
      ).lean();

    if (!updatedItem) {
      throw new AppError(
        "Unable to apply voting result",
        409,
        VOTE_ERROR_CODES.ITEM_CONFLICT
      );
    }

    return {
      vote: finalizedVote,

      itineraryItem: updatedItem,

      isTie: result.isTie,

      alreadyFinalized: false,
    };
  });
};