import { Vote } from "./vote.model.js";
import { ItemVote } from "./item-vote.model.js";

import {
  VOTE_STATUS,
} from "../../constants/voting.constants.js";

// Create voting session
export const createVote = async (
  data,
  dbSession = null
) => {
  const vote = new Vote(data);

  return vote.save({
    session: dbSession,
  });
};

// Retrieve a trip-specific voting session
export const findVoteById = async (
  tripId,
  voteId,
  dbSession = null
) => {
  return Vote.findOne({
    _id: voteId,
    tripId,
  })
    .session(dbSession)
    .lean();
};

// Retrieve an open vote for an itinerary item
export const findOpenVoteByItem = async (
  tripId,
  itineraryItemId,
  dbSession = null
) => {
  return Vote.findOne({
    tripId,
    itineraryItemId,
    status: VOTE_STATUS.OPEN,
  })
    .session(dbSession)
    .lean();
};

// Check whether a participant already voted
export const findParticipantBallot = async (
  voteId,
  userId,
  dbSession = null
) => {
  return ItemVote.findOne({
    voteId,
    userId,
  })
    .session(dbSession)
    .lean();
};

// Atomically reserve a ballot position
export const reserveBallot = async ({
  voteId,
  tripId,
  userId,
  optionId,
  now,
  dbSession,
}) => {
  return Vote.findOneAndUpdate(
    {
      _id: voteId,
      tripId,

      status: VOTE_STATUS.OPEN,

      openedAt: {
        $lte: now,
      },

      deadlineAt: {
        $gt: now,
      },

      eligibleVoterIds: userId,

      "options._id": optionId,

      $expr: {
        $lt: [
          "$ballotCount",
          { $size: "$eligibleVoterIds" },
        ],
      },
    },
    {
      $inc: {
        ballotCount: 1,
      },
    },
    {
      returnDocument: "after",
      runValidators: true,
      session: dbSession,
    }
  ).lean();
};

// Create participant ballot
export const createBallot = async (
  data,
  dbSession
) => {
  const ballot = new ItemVote(data);

  return ballot.save({
    session: dbSession,
  });
};

// Retrieve all ballots for resolution
export const findBallotsByVoteId = async (
  voteId,
  dbSession = null
) => {
  return ItemVote.find({
    voteId,
  })
    .session(dbSession)
    .lean();
};

// Find votes whose deadlines have passed
export const findExpiredVotes = async (
  now = new Date(),
  limit = 100
) => {
  return Vote.find({
    status: VOTE_STATUS.OPEN,

    deadlineAt: {
      $lte: now,
    },
  })
    .sort({
      deadlineAt: 1,
      _id: 1,
    })
    .limit(limit)
    .lean();
};

// Finalize a voting session
export const finalizeVote = async ({
  voteId,
  tripId,
  now,
  expectedBallotCount,
  result,
  dbSession,
}) => {
  const hasWinner =
    result.winningOptionId !== null;

  return Vote.findOneAndUpdate(
    {
      _id: voteId,
      tripId,
      status: VOTE_STATUS.OPEN,

      deadlineAt: {
        $lte: now,
      },

      ballotCount: expectedBallotCount,
    },
    {
      $set: {
        status: hasWinner
          ? VOTE_STATUS.RESOLVED
          : VOTE_STATUS.CANCELLED,

        winningOptionId:
          result.winningOptionId,

        results: result.results,

        resolvedAt: now,

        cancellationReason: hasWinner
          ? null
          : "no_votes",
      },
    },
    {
      returnDocument: "after",
      runValidators: true,
      session: dbSession,
    }
  ).lean();
};