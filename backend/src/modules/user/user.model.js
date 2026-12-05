import mongoose from "mongoose";

import { USER_ROLES } from "../../constants/roles.js";
import { USER_STATUS } from "../../constants/user.constants.js";

import {
  DIETARY_TAGS,
  ACTIVITY_CATEGORIES,
  CURRENCIES,
} from "../../constants/travel.constants.js";

const { Schema, model } = mongoose;

// Travel preferences sub-schema
const preferencesSchema = new Schema(
  {
    dietaryTags: {
      type: [
        {
          type: String,
          enum: Object.values(DIETARY_TAGS),
        },
      ],
      default: [],
    },

    activityCategories: {
      type: [
        {
          type: String,
          enum: Object.values(ACTIVITY_CATEGORIES),
        },
      ],
      default: [],
    },

    budgetCeilingMinor: {
      type: Number,
      default: null,
      min: 0,
      validate: {
        validator: (value) =>
          value === null || Number.isSafeInteger(value),

        message: "Budget must be a safe integer",
      },
    },

    currency: {
      type: String,
      enum: Object.values(CURRENCIES),
      default: CURRENCIES.INR,
    },
  },
  {
    _id: false,
  }
);

// User schema
const userSchema = new Schema(
  {
    name: {
      type: String,
      required: [true, "Name is required"],
      trim: true,
      minlength: 2,
      maxlength: 100,
    },

    email: {
      type: String,
      required: [true, "Email is required"],
      unique: true,
      lowercase: true,
      trim: true,
      maxlength: 254,
      match: [
        /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
        "Invalid email address",
      ],
    },

    passwordHash: {
      type: String,
      required: [true, "Password hash is required"],
      select: false,
    },

    avatarUrl: {
      type: String,
      default: null,
      trim: true,
      maxlength: 2048,
    },

    role: {
      type: String,
      enum: Object.values(USER_ROLES),
      default: USER_ROLES.USER,
    },

    status: {
      type: String,
      enum: Object.values(USER_STATUS),
      default: USER_STATUS.ACTIVE,
    },

    preferences: {
      type: preferencesSchema,
      default: () => ({}),
    },

lastLoginAt: {
  type: Date,
  default: null,
},

authMutationVersion: {
  type: Number,
  default: 0,
  min: 0,
  select: false,
},
  },
  {
    timestamps: true,

    collection: "users",

    toJSON: {
      transform: (_doc, ret) => {
        delete ret.passwordHash;
        delete ret.__v;

        return ret;
      },
    },
  }
);

// Database indexes
userSchema.index({
  status: 1,
  createdAt: -1,
});

// Export model
export const User = model("User", userSchema);