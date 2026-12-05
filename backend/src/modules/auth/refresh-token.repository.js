import {
  RefreshToken,
} from "./refresh-token.model.js";

import {
  TOKEN_REVOCATION_REASONS,
} from "../../constants/auth.constants.js";

export const createRefreshTokenRecord = async (
  data,
  dbSession = null
) => {
  const token = new RefreshToken(data);

  return token.save({
    session: dbSession,
  });
};

export const findRefreshTokenByHash = async (
  tokenHash,
  dbSession = null
) => {
  return RefreshToken.findOne({
    tokenHash,
  })
    .session(dbSession)
    .lean();
};

export const revokeRefreshToken = async (
  tokenId,
  reason,
  replacementId = null,
  dbSession = null
) => {
  return RefreshToken.findOneAndUpdate(
    {
      _id: tokenId,
      revokedAt: null,
      expiresAt: { $gt: new Date() },
    },

    {
      $set: {
        revokedAt: new Date(),
        revocationReason: reason,
        replacedByTokenId: replacementId,
      },
    },

    {
      returnDocument: "after",
      runValidators: true,
      session: dbSession,
    }
  );
};

export const revokeSessionTokens = async (
  sessionId,
  reason = TOKEN_REVOCATION_REASONS.LOGOUT,
  dbSession = null
) => {
  return RefreshToken.updateMany(
    {
      sessionId,
      revokedAt: null,
    },

    {
      $set: {
        revokedAt: new Date(),
        revocationReason: reason,
      },
    },

    {
      runValidators: true,
      session: dbSession,
    }
  );
};

export const revokeAllUserTokens = async (
  userId,
  reason = TOKEN_REVOCATION_REASONS.LOGOUT_ALL,
  dbSession = null
) => {
  return RefreshToken.updateMany(
    {
      userId,
      revokedAt: null,
    },

    {
      $set: {
        revokedAt: new Date(),
        revocationReason: reason,
      },
    },

    {
      runValidators: true,
      session: dbSession,
    }
  );
};

export const findActiveSessionToken = async (
  sessionId,
  dbSession = null
) => {
  return RefreshToken.findOne({
    sessionId,
    revokedAt: null,
    expiresAt: {
      $gt: new Date(),
    },
  })
    .session(dbSession)
    .lean();
};

export const findActiveUserSessions = async (
  userId,
  dbSession = null
) => {
  return RefreshToken.find({
    userId,
    revokedAt: null,
    expiresAt: {
      $gt: new Date(),
    },
  })
    .sort({
      createdAt: -1,
      _id: -1,
    })
    .session(dbSession)
    .lean();
};

// Find an active session belonging
// to a specific user.
export const findOwnedActiveSession = async (
  userId,
  sessionId,
  dbSession = null
) => {
  return RefreshToken.findOne({
    userId,
    sessionId,
    revokedAt: null,

    expiresAt: {
      $gt: new Date(),
    },
  })
    .session(dbSession)
    .lean();
};

// Find the original token record for
// each session family.
export const findSessionFamilyOrigins = async (
  userId,
  sessionIds,
  dbSession = null
) => {
  return RefreshToken.aggregate([
    {
      $match: {
        userId,
        sessionId: {
          $in: sessionIds,
        },
      },
    },

    {
      $sort: {
        createdAt: 1,
        _id: 1,
      },
    },

    {
      $group: {
        _id: "$sessionId",

        sessionCreatedAt: {
          $first: "$createdAt",
        },
      },
    },
  ]).session(dbSession);
};

// Revoke a session only if it belongs
// to the authenticated user.
export const revokeOwnedSessionTokens = async (
  userId,
  sessionId,
  reason = TOKEN_REVOCATION_REASONS.SESSION_REVOKED,
  dbSession = null
) => {
  return RefreshToken.updateMany(
    {
      userId,
      sessionId,
      revokedAt: null,
    },

    {
      $set: {
        revokedAt: new Date(),
        revocationReason: reason,
      },
    },

    {
      runValidators: true,
      session: dbSession,
    }
  );
};