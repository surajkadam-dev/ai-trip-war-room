import mongoose from "mongoose";

import {
  TOKEN_REVOCATION_REASONS,
  AUTH_LIMITS,
} from "../../constants/auth.constants.js";

const { Schema, model } = mongoose;

const refreshTokenSchema = new Schema(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      immutable: true,
    },

    sessionId: {
      type: String,
      required: true,
      immutable: true,
    },

    tokenHash: {
      type: String,
      required: true,
      unique: true,
      select: false,
      immutable: true,
      match: /^[a-f0-9]{64}$/,
    },

    expiresAt: {
      type: Date,
      required: true,
      immutable: true,
    },

    revokedAt: {
      type: Date,
      default: null,
    },

    revocationReason: {
      type: String,
      enum: Object.values(
        TOKEN_REVOCATION_REASONS
      ),
      default: null,
    },

    replacedByTokenId: {
      type: Schema.Types.ObjectId,
      ref: "RefreshToken",
      default: null,
    },

    userAgent: {
      type: String,
      maxlength: AUTH_LIMITS.MAX_USER_AGENT_LENGTH,
      default: null,
    },
  },

  {
    timestamps: true,
    collection: "refresh_tokens",

    toJSON: {
      transform(_doc, ret) {
        delete ret.tokenHash;
        delete ret.__v;

        return ret;
      },
    },
  }
);

// Automatically remove expired token records.
refreshTokenSchema.index(
  { expiresAt: 1 },
  { expireAfterSeconds: 0 }
);

// User session queries.
refreshTokenSchema.index({
  userId: 1,
  revokedAt: 1,
  expiresAt: 1,
});

// Session-family queries.
refreshTokenSchema.index({
  sessionId: 1,
  revokedAt: 1,
});

// Only one unrevoked token per session family.
refreshTokenSchema.index(
  { sessionId: 1 },
  {
    unique: true,

    partialFilterExpression: {
      revokedAt: null,
    },

    name: "unique_active_refresh_per_session",
  }
);

export const RefreshToken = model(
  "RefreshToken",
  refreshTokenSchema
);