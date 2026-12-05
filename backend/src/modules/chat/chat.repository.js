import mongoose from "mongoose";

import {
  ChatMessage,
} from "./chat-message.model.js";

import {
  CHAT_LIMITS,
  MESSAGE_TYPES,
} from "../../constants/chat.constants.js";

import {
  encodeMessageCursor,
  decodeMessageCursor,
} from "../../utils/cursor.utils.js";

// Create message
export const createChatMessage = async (
  data,
  dbSession = null
) => {
  const message = new ChatMessage(data);

  return message.save({
    session: dbSession,
  });
};

// Find a message inside a specific trip
export const findChatMessageById = async (
  tripId,
  messageId
) => {
  return ChatMessage.findOne({
    _id: messageId,
    tripId,
  }).lean();
};

// Find previously submitted client message
export const findMessageByClientId = async ({
  tripId,
  userId,
  clientMessageId,
}) => {
  return ChatMessage.findOne({
    tripId,
    userId,
    clientMessageId,
    messageType: MESSAGE_TYPES.CHAT,
  }).lean();
};

// Retrieve paginated message history
export const findMessageHistory = async ({
  tripId,
  cursor,
  limit = CHAT_LIMITS.DEFAULT_PAGE_SIZE,
}) => {
  const filter = {
    tripId,
  };

  if (cursor) {
    const boundary = decodeMessageCursor(
      cursor,
      tripId
    );

    filter.$or = [
      {
        createdAt: {
          $lt: boundary.createdAt,
        },
      },
      {
        createdAt: boundary.createdAt,

        _id: {
          $lt: boundary.id,
        },
      },
    ];
  }

  const messages = await ChatMessage.find(
    filter
  )
    .sort({
      createdAt: -1,
      _id: -1,
    })
    .limit(limit + 1)
    .lean();

  const hasMore = messages.length > limit;

  const page = messages.slice(0, limit);

  const nextCursor =
    hasMore && page.length > 0
      ? encodeMessageCursor(
          page[page.length - 1]
        )
      : null;

  return {
    messages: page,
    pagination: {
      hasMore,
      nextCursor,
      limit,
    },
  };
};

// Atomically add or replace a reaction
export const setMessageReaction = async ({
  tripId,
  messageId,
  userId,
  emoji,
}) => {
  const reactorId =
    new mongoose.Types.ObjectId(
      String(userId)
    );

  return ChatMessage.findOneAndUpdate(
    {
      _id: messageId,
      tripId,
      isDeleted: false,

      $or: [
        {
          "reactions.userId": reactorId,
        },
        {
          $expr: {
            $lt: [
              { $size: "$reactions" },
              CHAT_LIMITS.MAX_REACTIONS,
            ],
          },
        },
      ],
    },
    [
      {
        $set: {
          reactions: {
            $concatArrays: [
              {
                $filter: {
                  input: "$reactions",
                  as: "reaction",

                  cond: {
                    $ne: [
                      "$$reaction.userId",
                      reactorId,
                    ],
                  },
                },
              },
              [
                {
                  userId: reactorId,
                  emoji: {
                    $literal: emoji,
                  },
                  reactedAt: "$$NOW",
                },
              ],
            ],
          },
          updatedAt: "$$NOW",
        },
      },
    ],
    {
      returnDocument: "after",
      updatePipeline: true,
    }
  ).lean();
};

// Remove participant reaction
export const removeMessageReaction = async ({
  tripId,
  messageId,
  userId,
}) => {
  return ChatMessage.findOneAndUpdate(
    {
      _id: messageId,
      tripId,
      isDeleted: false,
    },
    {
      $pull: {
        reactions: {
          userId,
        },
      },
    },
    {
      returnDocument: "after",
      runValidators: true,
    }
  ).lean();
};

// Soft-delete a message
export const softDeleteMessage = async ({
  tripId,
  messageId,
  actorUserId,
  isLeader,
}) => {
  const filter = {
    _id: messageId,
    tripId,
    messageType: MESSAGE_TYPES.CHAT,
    isDeleted: false,
  };

  if (!isLeader) {
    filter.userId = actorUserId;
  }

  return ChatMessage.findOneAndUpdate(
    filter,
    {
      $set: {
        isDeleted: true,
        deletedAt: new Date(),
        deletedByUserId: actorUserId,
        reactions: [],
      },
    },
    {
      returnDocument: "after",
      runValidators: true,
    }
  ).lean();
};