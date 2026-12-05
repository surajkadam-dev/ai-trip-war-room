import { Interaction } from "./interaction.model.js";

import {
  RECOMMENDATION_LIMITS,
} from "../../constants/interaction.constants.js";

export const createInteraction = async (
  data,
  dbSession = null
) => {
  const interaction = new Interaction(data);

  return interaction.save({
    session: dbSession,
  });
};

export const findInteractionByEventId = async ({
  userId,
  eventId,
  dbSession = null,
}) => {
  return Interaction.findOne({
    userId,
    eventId,
  })
    .session(dbSession)
    .lean();
};

export const findUserInteractions = async ({
  userId,
  since,
  limit = RECOMMENDATION_LIMITS.MAX_INTERACTIONS,
}) => {
  return Interaction.find({
    userId,

    createdAt: {
      $gte: since,
    },
  })
    .sort({
      createdAt: -1,
      _id: -1,
    })
    .limit(limit)
    .lean();
};

export const findPeerInteractions = async ({
  userId,
  venueIds,
  coTravelerIds,
  since,
}) => {
  const conditions = [];

  if (venueIds.length > 0) {
    conditions.push({
      venueId: {
        $in: venueIds,
      },
    });
  }

  if (coTravelerIds.length > 0) {
    conditions.push({
      userId: {
        $in: coTravelerIds,
      },
    });
  }

  if (conditions.length === 0) {
    return [];
  }

  return Interaction.find({
    userId: {
      $ne: userId,
    },

    createdAt: {
      $gte: since,
    },

    $or: conditions,
  })
    .sort({
      createdAt: -1,
      _id: -1,
    })
    .limit(
      RECOMMENDATION_LIMITS.MAX_PEER_INTERACTIONS
    )
    .lean();
};

export const findInteractionsForUsers = async ({
  userIds,
  since,
}) => {
  if (userIds.length === 0) {
    return [];
  }

  return Interaction.find({
    userId: {
      $in: userIds,
    },

    createdAt: {
      $gte: since,
    },
  })
    .sort({
      createdAt: -1,
      _id: -1,
    })
    .limit(
      RECOMMENDATION_LIMITS.MAX_PEER_INTERACTIONS
    )
    .lean();
};