import mongoose from "mongoose";

import {
  MESSAGE_TYPES,
  CHAT_LIMITS,
  REACTION_TYPES,
  SYSTEM_MESSAGE_TYPES,
  CONFLICT_TYPES,
} from "../../constants/chat.constants.js";

const { Schema, model } = mongoose;

// Individual participant reaction
const reactionSchema = new Schema(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    emoji: {
      type: String,
      required: true,
      enum: Object.values(REACTION_TYPES),
    },

    reactedAt: {
      type: Date,
      required: true,
      default: Date.now,
    },
  },
  {
    _id: false,
  }
);

// AI dataset citation
const aiSourceSchema = new Schema(
  {
    datasetVenueId: {
      type: String,
      required: true,
      maxlength: 100,
    },

    venueName: {
      type: String,
      required: true,
      maxlength: 150,
    },
  },
  {
    _id: false,
  }
);

// Structured metadata for generated messages
const metadataSchema = new Schema(
  {
    systemEvent: {
      type: String,
      enum: Object.values(SYSTEM_MESSAGE_TYPES),
      default: null,
    },

    conflictType: {
      type: String,
      enum: Object.values(CONFLICT_TYPES),
      default: null,
    },

    relatedUserId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },

    voteId: {
      type: Schema.Types.ObjectId,
      ref: "Vote",
      default: null,
    },

    itineraryItemIds: {
      type: [
        {
          type: Schema.Types.ObjectId,
          ref: "ItineraryItem",
        },
      ],

      default: [],

      validate: {
        validator: (ids) => ids.length <= 50,
        message: "Too many related itinerary items",
      },
    },

    aiSources: {
      type: [aiSourceSchema],
      default: [],

      validate: {
        validator: (sources) =>
          sources.length <= CHAT_LIMITS.MAX_AI_SOURCES,

        message: "Too many AI sources",
      },
    },
  },
  {
    _id: false,
  }
);

const chatMessageSchema = new Schema(
  {
    tripId: {
      type: Schema.Types.ObjectId,
      ref: "Trip",
      required: true,
      immutable: true,
    },

    // Null for AI and system-generated messages
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
      immutable: true,
    },

    messageType: {
      type: String,
      required: true,
      enum: Object.values(MESSAGE_TYPES),
      default: MESSAGE_TYPES.CHAT,
      immutable: true,
    },

    body: {
      type: String,
      required: true,
      trim: true,
      maxlength: CHAT_LIMITS.MAX_GENERATED_MESSAGE_LENGTH,
    },

    // Used to prevent duplicate message submissions
    clientMessageId: {
      type: String,
      default: null,
      immutable: true,
      maxlength: 36,
    },

    // Optional reply to another message
    replyToMessageId: {
      type: Schema.Types.ObjectId,
      ref: "ChatMessage",
      default: null,
      immutable: true,
    },

    reactions: {
      type: [reactionSchema],
      default: [],

      validate: {
        validator: (reactions) =>
          reactions.length <= CHAT_LIMITS.MAX_REACTIONS &&
          new Set(
            reactions.map((reaction) =>
              String(reaction.userId)
            )
          ).size === reactions.length,

        message: "Invalid message reactions",
      },
    },

    metadata: {
      type: metadataSchema,
      default: () => ({}),
    },

    isDeleted: {
      type: Boolean,
      default: false,
    },

    deletedAt: {
      type: Date,
      default: null,
    },

    deletedByUserId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
  },
  {
    timestamps: true,
    collection: "chat_messages",

    toJSON: {
      transform: (_doc, ret) => {
        delete ret.__v;

        if (ret.isDeleted) {
          ret.body = null;
          ret.reactions = [];
          ret.metadata = null;
        }

        return ret;
      },
    },
  }
);

// Document-level validation
chatMessageSchema.pre("validate", function () {
  if (this.messageType === MESSAGE_TYPES.CHAT) {
    if (!this.userId) {
      this.invalidate(
        "userId",
        "Chat message requires a user"
      );
    }

    if (!this.clientMessageId) {
      this.invalidate(
        "clientMessageId",
        "Client message ID is required"
      );
    }

    if (
      this.body?.length > CHAT_LIMITS.MAX_MESSAGE_LENGTH
    ) {
      this.invalidate(
        "body",
        "Chat message exceeds maximum length"
      );
    }
  } else {
    if (this.userId !== null) {
      this.invalidate(
        "userId",
        "Generated messages cannot have a user sender"
      );
    }

    if (this.clientMessageId !== null) {
      this.invalidate(
        "clientMessageId",
        "Generated messages cannot have a client message ID"
      );
    }
  }

  if (
    this.messageType === MESSAGE_TYPES.SYSTEM &&
    !this.metadata?.systemEvent
  ) {
    this.invalidate(
      "metadata.systemEvent",
      "System event type is required"
    );
  }

  if (
    this.messageType === MESSAGE_TYPES.CONFLICT &&
    !this.metadata?.conflictType
  ) {
    this.invalidate(
      "metadata.conflictType",
      "Conflict type is required"
    );
  }
});

// Efficient chronological message history
chatMessageSchema.index({
  tripId: 1,
  createdAt: -1,
  _id: -1,
});

// Prevent duplicate client messages
chatMessageSchema.index(
  {
    tripId: 1,
    userId: 1,
    clientMessageId: 1,
  },
  {
    unique: true,

    partialFilterExpression: {
      messageType: MESSAGE_TYPES.CHAT,
      clientMessageId: {
        $type: "string",
      },
    },
  }
);

// Retrieve messages by type
chatMessageSchema.index({
  tripId: 1,
  messageType: 1,
  createdAt: -1,
});

// User message history
chatMessageSchema.index({
  userId: 1,
  createdAt: -1,
});

export const ChatMessage = model(
  "ChatMessage",
  chatMessageSchema
);