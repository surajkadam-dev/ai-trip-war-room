import mongoose from "mongoose";

import {
  TRIP_STATUS,
  TRIP_LIMITS,
  BUDGET_SPLIT_TYPES,
} from "../../constants/trip.constants.js";

import { CURRENCIES } from
  "../../constants/travel.constants.js";

import { generateInviteCode } from
  "../../utils/invite-code.utils.js";

const { Schema, model } = mongoose;

// Geographic anchor for nearby venue searches
const locationSchema = new Schema(
  {
    type: {
      type: String,
      enum: ["Point"],
      default: "Point",
      required: true,
    },

    coordinates: {
      type: [Number],
      required: true,
      validate: {
        validator: (value) =>
          Array.isArray(value) &&
          value.length === 2 &&
          Number.isFinite(value[0]) &&
          Number.isFinite(value[1]) &&
          value[0] >= -180 &&
          value[0] <= 180 &&
          value[1] >= -90 &&
          value[1] <= 90,

        message: "Invalid geographic coordinates",
      },
    },
  },
  {
    _id: false,
  }
);

// Trip configuration
const tripSettingsSchema = new Schema(
  {
    searchRadiusKm: {
      type: Number,
      min: 0.1,
      max: 50,
      default: TRIP_LIMITS.DEFAULT_RADIUS_KM,
    },

    travelBufferMinutes: {
      type: Number,
      min: 0,
      max: 180,
      default:
        TRIP_LIMITS.DEFAULT_TRAVEL_BUFFER_MINUTES,
      validate: Number.isInteger,
    },

    budgetSplitType: {
      type: String,
      enum: Object.values(BUDGET_SPLIT_TYPES),
      default: BUDGET_SPLIT_TYPES.EQUAL,
    },

    maxParticipants: {
      type: Number,
      min: TRIP_LIMITS.MIN_PARTICIPANTS,
      max: TRIP_LIMITS.MAX_PARTICIPANTS,
      default: TRIP_LIMITS.MAX_PARTICIPANTS,
      validate: Number.isInteger,
    },

    allowJoining: {
      type: Boolean,
      default: true,
    },
  },
  {
    _id: false,
  }
);

// Main trip schema
const tripSchema = new Schema(
  {
    title: {
      type: String,
      required: [true, "Trip title is required"],
      trim: true,
      minlength: 3,
      maxlength: 120,
    },

    description: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: "",
    },

    destination: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      maxlength: 100,
    },

    anchorLocation: {
      type: locationSchema,
      required: true,
    },

    timezone: {
      type: String,
      default: "Asia/Kolkata",
      required: true,
      validate: {
        validator: (value) => {
          try {
            new Intl.DateTimeFormat("en", {
              timeZone: value,
            });

            return true;
          } catch {
            return false;
          }
        },

        message: "Invalid timezone",
      },
    },

    startDate: {
      type: Date,
      required: true,
    },

    endDate: {
      type: Date,
      required: true,
      validate: {
        validator: function (value) {
          return value >= this.startDate;
        },

        message:
          "End date cannot be before start date",
      },
    },

    createdBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      immutable: true,
    },

    leaderUserId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    inviteCode: {
      type: String,
      required: true,
      unique: true,
      uppercase: true,
      trim: true,
      select: false,
      default: generateInviteCode,
      match: /^[A-HJ-NP-Z2-9]{10}$/,
    },

    status: {
      type: String,
      enum: Object.values(TRIP_STATUS),
      default: TRIP_STATUS.PLANNING,
    },

    totalBudgetMinor: {
      type: Number,
      required: true,
      min: 0,
      validate: {
        validator: Number.isSafeInteger,
        message: "Budget must be a safe integer",
      },
    },

    currency: {
      type: String,
      enum: Object.values(CURRENCIES),
      default: CURRENCIES.INR,
    },

    isRoomLocked: {
      type: Boolean,
      default: false,
    },

boardVersion: {
  type: Number,
  default: 0,
  min: 0,
  validate: {
    validator: Number.isSafeInteger,
    message: "Board version must be a safe integer",
  },
},

eventSequence: {
  type: Number,
  required: true,
  default: 0,
  min: 0,
  validate: {
    validator: Number.isSafeInteger,
    message: "Event sequence must be a safe integer",
  },
},

    settings: {
      type: tripSettingsSchema,
      default: () => ({}),
    },

    finalizedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
    collection: "trips",

    toJSON: {
      transform: (_doc, ret) => {
        delete ret.__v;
        delete ret.inviteCode;

        return ret;
      },
    },
  }
);

// Dashboard and ownership queries
tripSchema.index({
  leaderUserId: 1,
  status: 1,
  updatedAt: -1,
});

// Trip history queries
tripSchema.index({
  createdBy: 1,
  createdAt: -1,
});

export const Trip = model("Trip", tripSchema);