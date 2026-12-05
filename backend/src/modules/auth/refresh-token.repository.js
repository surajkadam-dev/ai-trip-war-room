import { RefreshToken } from "./refresh-token.model.js";

// Store a refresh token
export const createRefreshTokenRecord = async (
  data,
  dbSession = null
) => {
  const record = new RefreshToken(data);

  return record.save({
    session: dbSession,
  });
};

// Find a token, including revoked tokens
export const findRefreshTokenByHash = async (
  tokenHash,
  dbSession = null
) => {
  return RefreshToken.findOne({
    tokenHash,
  }).session(dbSession);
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

// Revoke all active tokens in a session
export const revokeSessionTokens = async (
  sessionId,
  reason = "logout",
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

// Revoke all sessions belonging to a user
export const revokeAllUserTokens = async (
  userId,
  reason = "logout_all",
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