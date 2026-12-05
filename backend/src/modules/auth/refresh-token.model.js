import mongoose from "mongoose";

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
    },

    revokedAt: {
      type: Date,
      default: null,
    },

    revocationReason: {
      type: String,
      enum: [
        "rotated",
        "logout",
        "logout_all",
        "token_reuse",
        "password_changed",
        "account_disabled",
      ],
      default: null,
    },

    replacedByTokenId: {
      type: Schema.Types.ObjectId,
      ref: "RefreshToken",
      default: null,
    },

    userAgent: {
      type: String,
      trim: true,
      maxlength: 512,
      default: null,
    },
  },
  {
    timestamps: true,
    collection: "refresh_tokens",

    toJSON: {
      transform: (_doc, ret) => {
        delete ret.tokenHash;
        delete ret.__v;

        return ret;
      },
    },
  }
);

// Automatically delete expired tokens
refreshTokenSchema.index(
  { expiresAt: 1 },
  { expireAfterSeconds: 0 }
);

// Find active sessions belonging to a user
refreshTokenSchema.index({
  userId: 1,
  revokedAt: 1,
  expiresAt: 1,
});

// Find tokens belonging to the same session
refreshTokenSchema.index({
  sessionId: 1,
  revokedAt: 1,
});

export const RefreshToken = model(
  "RefreshToken",
  refreshTokenSchema
);