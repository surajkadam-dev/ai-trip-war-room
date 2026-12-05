import mongoose from "mongoose";

import { TRIP_ROLES } from
  "../../constants/roles.js";

import { TRIP_MEMBER_STATUS } from
  "../../constants/trip.constants.js";

const { Schema, model } = mongoose;

const tripMemberSchema = new Schema(
  {
    tripId: {
      type: Schema.Types.ObjectId,
      ref: "Trip",
      required: true,
      immutable: true,
    },

    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      immutable: true,
    },

    role: {
      type: String,
      enum: Object.values(TRIP_ROLES),
      default: TRIP_ROLES.PLANNER,
    },

    status: {
      type: String,
      enum: Object.values(TRIP_MEMBER_STATUS),
      default: TRIP_MEMBER_STATUS.ACTIVE,
    },

    budgetCeilingMinor: {
      type: Number,
      default: null,
      min: 0,
      validate: {
        validator: (value) =>
          value === null ||
          Number.isSafeInteger(value),

        message: "Budget must be a safe integer",
      },
    },

    budgetWeight: {
      type: Number,
      default: 1,
      min: 1,
      max: 100,
      validate: {
        validator: Number.isInteger,
        message: "Budget weight must be an integer",
      },
    },

    isMuted: {
      type: Boolean,
      default: false,
    },

    mutedUntil: {
      type: Date,
      default: null,
    },

    joinedAt: {
      type: Date,
      default: Date.now,
    },

    leftAt: {
      type: Date,
      default: null,
    },

    removedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },

    lastActiveAt: {
      type: Date,
      default: Date.now,
    },
  },
  {
    timestamps: true,
    collection: "trip_members",

    toJSON: {
      transform: (_doc, ret) => {
        delete ret.__v;

        return ret;
      },
    },
  }
);

// Prevent duplicate membership
tripMemberSchema.index(
  {
    tripId: 1,
    userId: 1,
  },
  {
    unique: true,
  }
);

// Find trips belonging to a user
tripMemberSchema.index({
  userId: 1,
  status: 1,
  lastActiveAt: -1,
});

// Retrieve active room participants
tripMemberSchema.index({
  tripId: 1,
  status: 1,
  role: 1,
});

// Enforce at most one active leader per trip
tripMemberSchema.index(
  {
    tripId: 1,
  },
  {
    unique: true,
    partialFilterExpression: {
      role: TRIP_ROLES.LEADER,
      status: TRIP_MEMBER_STATUS.ACTIVE,
    },
  }
);

export const TripMember = model(
  "TripMember",
  tripMemberSchema
);