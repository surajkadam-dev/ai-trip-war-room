import { AppError } from "../../utils/app-error.js";

import {
  MESSAGE_TYPES,
  CHAT_ERROR_CODES,
} from "../../constants/chat.constants.js";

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

import { User } from "../user/user.model.js";
import { Trip } from "../trip/trip.model.js";

import {
  TripMember,
} from "../trip/trip.member.model.js";

import {
  sendMessageSchema,
  messageHistorySchema,
  setReactionSchema,
} from "./chat.validation.js";

import {
  createChatMessage,
  findChatMessageById,
  findMessageByClientId,
  findMessageHistory,
  setMessageReaction,
  removeMessageReaction,
  softDeleteMessage,
} from "./chat.repository.js";

const validateInput = (schema, input) => {
  const result = schema.safeParse(input);

  if (!result.success) {
    throw new AppError(
      "Invalid chat request",
      400,
      "VALIDATION_ERROR",
      result.error.issues
    );
  }

  return result.data;
};

// Explicit public message serializer
const serializeMessage = (message) => ({
  _id: message._id,
  tripId: message.tripId,
  userId: message.userId,
  messageType: message.messageType,

  body: message.isDeleted
    ? null
    : message.body,

  clientMessageId:
    message.clientMessageId,

  replyToMessageId:
    message.replyToMessageId,

  reactions: message.isDeleted
    ? []
    : message.reactions,

  metadata: message.isDeleted
    ? null
    : message.metadata,

  isDeleted: message.isDeleted,
  deletedAt: message.deletedAt,

  createdAt: message.createdAt,
  updatedAt: message.updatedAt,
});

// Validate active user and trip membership
const requireChatMember = async ({
  tripId,
  userId,
  write = false,
}) => {
  const [user, member, trip] =
    await Promise.all([
      User.findOne({
        _id: userId,
        status: USER_STATUS.ACTIVE,
      })
        .select("_id")
        .lean(),

      TripMember.findOne({
        tripId,
        userId,
        status: TRIP_MEMBER_STATUS.ACTIVE,
      }).lean(),

      Trip.findById(tripId).lean(),
    ]);

  if (!user || !member || !trip) {
    throw new AppError(
      "You cannot access this trip chat",
      403,
      CHAT_ERROR_CODES.NOT_ALLOWED
    );
  }

  if (write) {
    const allowedRoles = [
      TRIP_ROLES.PLANNER,
      TRIP_ROLES.LEADER,
    ];

    if (!allowedRoles.includes(member.role)) {
      throw new AppError(
        "You do not have chat write permission",
        403,
        CHAT_ERROR_CODES.NOT_ALLOWED
      );
    }

    if (member.isMuted) {
      throw new AppError(
        "You have been muted in this trip",
        403,
        CHAT_ERROR_CODES.MEMBER_MUTED
      );
    }

    if (
      trip.isRoomLocked ||
      trip.status !== TRIP_STATUS.PLANNING
    ) {
      throw new AppError(
        "Trip chat is read-only",
        409,
        CHAT_ERROR_CODES.ROOM_LOCKED
      );
    }
  }

  return {
    member,
    trip,
  };
};

const ensureSameMessage = (
  existing,
  input
) => {
  const sameBody =
    existing.body === input.body;

  const sameReply =
    String(existing.replyToMessageId ?? "") ===
    String(input.replyToMessageId ?? "");

  if (!sameBody || !sameReply) {
    throw new AppError(
      "Client message ID was already used for another message",
      409,
      CHAT_ERROR_CODES.IDEMPOTENCY_CONFLICT
    );
  }
};

export const sendChatMessage = async ({
  tripId,
  actorUserId,
  input,
}) => {
  const data = validateInput(
    sendMessageSchema,
    input
  );

  await requireChatMember({
    tripId,
    userId: actorUserId,
    write: true,
  });

  const lookup = {
    tripId,
    userId: actorUserId,
    clientMessageId: data.clientMessageId,
  };

  const existing =
    await findMessageByClientId(lookup);

  if (existing) {
    ensureSameMessage(existing, data);

    return {
      message: serializeMessage(existing),
      duplicate: true,
    };
  }

  // Validate reply belongs to the same trip
  if (data.replyToMessageId) {
    const replyMessage =
      await findChatMessageById(
        tripId,
        data.replyToMessageId
      );

    if (
      !replyMessage ||
      replyMessage.isDeleted
    ) {
      throw new AppError(
        "Cannot reply to this message",
        400,
        CHAT_ERROR_CODES.INVALID_REPLY
      );
    }
  }

  try {
    const message = await createChatMessage({
      tripId,
      userId: actorUserId,

      messageType: MESSAGE_TYPES.CHAT,

      body: data.body,

      clientMessageId:
        data.clientMessageId,

      replyToMessageId:
        data.replyToMessageId,
    });

    return {
      message: serializeMessage(message),
      duplicate: false,
    };
  } catch (error) {
    // Handle concurrent duplicate submissions
    if (error.code === 11000) {
      const duplicate =
        await findMessageByClientId(lookup);

      if (duplicate) {
        ensureSameMessage(duplicate, data);

        return {
          message: serializeMessage(duplicate),
          duplicate: true,
        };
      }
    }

    throw error;
  }
};
export const getChatHistory = async ({
  tripId,
  actorUserId,
  input = {},
}) => {
  const data = validateInput(
    messageHistorySchema,
    input
  );

  await requireChatMember({
    tripId,
    userId: actorUserId,
  });

  const result = await findMessageHistory({
    tripId,
    cursor: data.cursor,
    limit: data.limit,
  });

  return {
    messages: result.messages.map(
      serializeMessage
    ),

    pagination: result.pagination,
  };
};

export const reactToMessage = async ({
  tripId,
  messageId,
  actorUserId,
  input,
}) => {
  const data = validateInput(
    setReactionSchema,
    input
  );

  await requireChatMember({
    tripId,
    userId: actorUserId,
    write: true,
  });

  const message = await setMessageReaction({
    tripId,
    messageId,
    userId: actorUserId,
    emoji: data.emoji,
  });

  if (!message) {
    const existing =
      await findChatMessageById(
        tripId,
        messageId
      );

    if (!existing) {
      throw new AppError(
        "Message not found",
        404,
        CHAT_ERROR_CODES.NOT_FOUND
      );
    }

    if (existing.isDeleted) {
      throw new AppError(
        "Message has been deleted",
        409,
        CHAT_ERROR_CODES.MESSAGE_DELETED
      );
    }

    throw new AppError(
      "Maximum reactions reached",
      409,
      CHAT_ERROR_CODES.REACTION_LIMIT
    );
  }

  return serializeMessage(message);
};

export const unreactToMessage = async ({
  tripId,
  messageId,
  actorUserId,
}) => {
  await requireChatMember({
    tripId,
    userId: actorUserId,
    write: true,
  });

  const message =
    await removeMessageReaction({
      tripId,
      messageId,
      userId: actorUserId,
    });

  if (!message) {
    throw new AppError(
      "Message is unavailable",
      404,
      CHAT_ERROR_CODES.NOT_FOUND
    );
  }

  return serializeMessage(message);
};

export const deleteChatMessage = async ({
  tripId,
  messageId,
  actorUserId,
}) => {
  const { member } =
    await requireChatMember({
      tripId,
      userId: actorUserId,
    });

  const existing =
    await findChatMessageById(
      tripId,
      messageId
    );

  if (!existing) {
    throw new AppError(
      "Message not found",
      404,
      CHAT_ERROR_CODES.NOT_FOUND
    );
  }

  const isLeader =
    member.role === TRIP_ROLES.LEADER;

  const isOwner =
    String(existing.userId) ===
    String(actorUserId);

  if (
    existing.messageType !== MESSAGE_TYPES.CHAT ||
    (!isLeader && !isOwner) ||
    member.role === TRIP_ROLES.VIEWER
  ) {
    throw new AppError(
      "You cannot delete this message",
      403,
      CHAT_ERROR_CODES.NOT_ALLOWED
    );
  }

  // Idempotent deletion
  if (existing.isDeleted) {
    return serializeMessage(existing);
  }

  const deleted = await softDeleteMessage({
    tripId,
    messageId,
    actorUserId,
    isLeader,
  });

  if (!deleted) {
    const current =
      await findChatMessageById(
        tripId,
        messageId
      );

    if (current?.isDeleted) {
      return serializeMessage(current);
    }

    throw new AppError(
      "Unable to delete message",
      409,
      CHAT_ERROR_CODES.NOT_ALLOWED
    );
  }

  return serializeMessage(deleted);
};

// Trusted internal backend operation only
const createGeneratedMessage = async ({
  tripId,
  messageType,
  body,
  metadata,
  dbSession = null,
}) => {
  const trip = await Trip.findById(tripId)
    .select("_id")
    .session(dbSession)
    .lean();

  if (!trip) {
    throw new AppError(
      "Trip not found",
      404,
      "TRIP_NOT_FOUND"
    );
  }

  const message = await createChatMessage(
    {
      tripId,
      userId: null,
      clientMessageId: null,
      messageType,
      body,
      metadata,
    },
    dbSession
  );

  return serializeMessage(message);
};

// AI Concierge response
export const createAIAnswerMessage = async ({
  tripId,
  body,
  sources = [],
  dbSession = null,
}) => {
  return createGeneratedMessage({
    tripId,
    messageType: MESSAGE_TYPES.AI_ANSWER,
    body,

    metadata: {
      aiSources: sources,
    },

    dbSession,
  });
};

// System-generated notification
export const createSystemMessage = async ({
  tripId,
  body,
  event,
  relatedUserId = null,
  voteId = null,
  dbSession = null,
}) => {
  return createGeneratedMessage({
    tripId,
    messageType: MESSAGE_TYPES.SYSTEM,
    body,

    metadata: {
      systemEvent: event,
      relatedUserId,
      voteId,
    },

    dbSession,
  });
};

// Conflict engine notification
export const createConflictMessage = async ({
  tripId,
  body,
  conflictType,
  itineraryItemIds = [],
  dbSession = null,
}) => {
  return createGeneratedMessage({
    tripId,
    messageType: MESSAGE_TYPES.CONFLICT,
    body,

    metadata: {
      conflictType,
      itineraryItemIds,
    },

    dbSession,
  });
};