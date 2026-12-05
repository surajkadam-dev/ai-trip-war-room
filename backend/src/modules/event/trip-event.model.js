import mongoose from "mongoose";

import {
  TRIP_EVENT_TYPES,
  EVENT_ACTOR_TYPES,
  EVENT_CATEGORIES,
  EVENT_CATEGORY_MAP,
  EVENT_LIMITS,
} from "../../constants/event.constants.js";

const { Schema, model } = mongoose;

const tripEventSchema = new Schema(
  {
    tripId: {
      type: Schema.Types.ObjectId,
      ref: "Trip",
      required: true,
      immutable: true,
    },

    sequence: {
      type: Number,
      required: true,
      min: 1,
      immutable: true,

      validate: {
        validator: Number.isSafeInteger,
        message: "Invalid event sequence",
      },
    },

    eventId: {
      type: String,
      required: true,
      trim: true,
      maxlength: EVENT_LIMITS.MAX_EVENT_ID_LENGTH,
      immutable: true,
    },

    eventType: {
      type: String,
      required: true,
      enum: Object.values(TRIP_EVENT_TYPES),
      immutable: true,
    },

    category: {
      type: String,
      required: true,
      enum: Object.values(EVENT_CATEGORIES),
      immutable: true,
    },

    actorType: {
      type: String,
      required: true,
      enum: Object.values(EVENT_ACTOR_TYPES),
      immutable: true,
    },

    actorUserId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
      immutable: true,
    },

    payload: {
      type: Schema.Types.Mixed,
      required: true,
      default: () => ({}),
      immutable: true,

      validate: {
        validator: (value) => {
          try {
            return (
              Buffer.byteLength(
                JSON.stringify(value),
                "utf8"
              ) <= EVENT_LIMITS.MAX_PAYLOAD_BYTES
            );
          } catch {
            return false;
          }
        },

        message: "Event payload exceeds allowed size",
      },
    },

    requestHash: {
      type: String,
      required: true,
      match: /^[a-f0-9]{64}$/,
      immutable: true,
      select: false,
    },

    correlationId: {
      type: String,
      default: null,
      maxlength: 128,
      immutable: true,
    },

    schemaVersion: {
      type: Number,
      default: 1,
      required: true,
      immutable: true,
      min: 1,
      validate: Number.isSafeInteger,
    },
  },
  {
    collection: "trip_events",

    timestamps: {
      createdAt: true,
      updatedAt: false,
    },

    minimize: false,

    versionKey: false,

    toJSON: {
      transform: (_doc, ret) => {
        delete ret.requestHash;
        return ret;
      },
    },
  }
);

tripEventSchema.pre("validate", function () {
  const isUser =
    this.actorType === EVENT_ACTOR_TYPES.USER;

  const isSystem =
    this.actorType === EVENT_ACTOR_TYPES.SYSTEM;

  if (isUser && !this.actorUserId) {
    this.invalidate(
      "actorUserId",
      "User events require an actor user ID"
    );
  }

  if (isSystem && this.actorUserId !== null) {
    this.invalidate(
      "actorUserId",
      "System events cannot have an actor user ID"
    );
  }

  if (
    EVENT_CATEGORY_MAP[this.eventType] !==
    this.category
  ) {
    this.invalidate(
      "category",
      "Event category does not match event type"
    );
  }
});

// Unique ordering within each trip
tripEventSchema.index(
  {
    tripId: 1,
    sequence: 1,
  },
  {
    unique: true,
  }
);

// Duplicate event protection
tripEventSchema.index(
  {
    tripId: 1,
    eventId: 1,
  },
  {
    unique: true,
  }
);

// Category-based audit history
tripEventSchema.index({
  tripId: 1,
  category: 1,
  sequence: 1,
});

// Actor activity history
tripEventSchema.index({
  tripId: 1,
  actorUserId: 1,
  sequence: -1,
});

// Analytics queries
tripEventSchema.index({
  tripId: 1,
  eventType: 1,
  createdAt: 1,
});

export const TripEvent = model(
  "TripEvent",
  tripEventSchema
);