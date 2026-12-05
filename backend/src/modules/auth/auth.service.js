import mongoose from "mongoose";

// Constants
import {
  USER_ROLES,
} from "../../constants/roles.js";

import {
  USER_STATUS,
} from "../../constants/user.constants.js";

import {
  AUTH_LIMITS,
  AUTH_ERROR_CODES,
  TOKEN_REVOCATION_REASONS,
} from "../../constants/auth.constants.js";

// Configuration
import { env } from "../../config/env.js";

import logger from "../../config/logger.js";

// Utilities
import {
  AppError,
} from "../../utils/app-error.js";

import {
  hashPassword,
  comparePassword,
  getDummyPasswordHash,
} from "../../utils/password.utils.js";

import {
  generateSessionId,
  generateRefreshToken,
  hashRefreshToken,
  getRefreshTokenExpiry,
  generateAccessToken,
} from "../../utils/token.utils.js";

// User repository
import {
  createUser,
  findUserByEmail,
  findUserByEmailWithPassword,
  findUserById,
  updateLastLogin,
  acquireAuthMutationGuard,
} from "../user/user.repository.js";

// Refresh token repository
import {
  createRefreshTokenRecord,
  findRefreshTokenByHash,
  revokeRefreshToken,
  revokeSessionTokens,
  revokeAllUserTokens,
  findActiveUserSessions,
  findOwnedActiveSession,
  findSessionFamilyOrigins,
  revokeOwnedSessionTokens,
} from "./refresh-token.repository.js";

// Validation
import {
  registerSchema,
  loginSchema,
  refreshTokenSchema,
} from "./auth.validation.js";

export const registerUser = async (input) => {
  const result = registerSchema.safeParse(input);

  if (!result.success) {
    throw new AppError(
      "Invalid registration data",
      400,
      AUTH_ERROR_CODES.VALIDATION_ERROR,
      result.error.issues
    );
  }

  const {
    name,
    email,
    password,
  } = result.data;

  const existingUser =
    await findUserByEmail(email);

  if (existingUser) {
    throw new AppError(
      "An account with this email already exists",
      409,
      AUTH_ERROR_CODES.EMAIL_ALREADY_EXISTS
    );
  }

  const passwordHash =
    await hashPassword(password);

  try {
    const user = await createUser({
      name,
      email,
      passwordHash,

      role: USER_ROLES.USER,

      status: USER_STATUS.ACTIVE,
    });

    return {
      id: String(user._id),
      name: user.name,
      email: user.email,
      role: user.role,
      status: user.status,
      createdAt: user.createdAt,
    };
  } catch (error) {
    if (
      error.code === 11000 &&
      (
        error.keyPattern?.email ||
        error.keyValue?.email
      )
    ) {
      throw new AppError(
        "An account with this email already exists",
        409,
        AUTH_ERROR_CODES.EMAIL_ALREADY_EXISTS
      );
    }

    throw error;
  }
};

export const loginUser = async (
  input,
  metadata = {}
) => {
  const result = loginSchema.safeParse(input);

  if (!result.success) {
    throw new AppError(
      "Invalid login data",
      400,
      AUTH_ERROR_CODES.VALIDATION_ERROR,

      result.error.issues.map((issue) => ({
        field: issue.path.join("."),
        message: issue.message,
      }))
    );
  }

  const { email, password } = result.data;

  // Retrieve the password hash explicitly.
  const user =
    await findUserByEmailWithPassword(email);

  // Perform bcrypt verification even when
  // the email does not exist.
  const passwordHash =
    user?.passwordHash ??
    (await getDummyPasswordHash());

  const isPasswordValid =
    await comparePassword(
      password,
      passwordHash
    );

  if (!user || !isPasswordValid) {
    throw new AppError(
      "Invalid email or password",
      401,
      AUTH_ERROR_CODES.INVALID_CREDENTIALS
    );
  }

  // Check status only after password verification.
  if (user.status !== USER_STATUS.ACTIVE) {
    throw new AppError(
      "This account is not available",
      403,
      AUTH_ERROR_CODES.ACCOUNT_DISABLED
    );
  }

  // Generate independent credentials for
  // this login session.
  const sessionId = generateSessionId();

  const refreshToken =
    generateRefreshToken();

  const tokenHash =
    hashRefreshToken(refreshToken);

  const expiresAt =
    getRefreshTokenExpiry();

  const accessToken =
    generateAccessToken(
      user,
      sessionId
    );

  const userAgent =
    typeof metadata.userAgent === "string"
      ? metadata.userAgent.slice(
          0,
          AUTH_LIMITS.MAX_USER_AGENT_LENGTH
        )
      : null;

  const dbSession =
    await mongoose.startSession();

  try {
    await dbSession.withTransaction(
      async () => {
    const guardResult =
      await acquireAuthMutationGuard(
        user._id,
        dbSession
      );

    if (guardResult.matchedCount !== 1) {
      throw new AppError(
        "Invalid email or password",
        401,
        AUTH_ERROR_CODES.INVALID_CREDENTIALS
      );
    }
        const currentUser =
          await findUserByEmailWithPassword(
            email,
            dbSession
          );

        if (
          !currentUser ||
          String(currentUser._id) !==
            String(user._id) ||
          currentUser.status !==
            USER_STATUS.ACTIVE ||
          currentUser.passwordHash !==
            user.passwordHash ||
          currentUser.role !== user.role
        ) {
          throw new AppError(
            "Account changed during login. Try again.",
            401,
            AUTH_ERROR_CODES.INVALID_CREDENTIALS
          );
        }

        await createRefreshTokenRecord(
          {
            userId: user._id,

            sessionId,

            tokenHash,

            expiresAt,

            userAgent,
          },

          dbSession
        );

        const updateResult =
          await updateLastLogin(
            user._id,
            dbSession
          );

        if (updateResult.matchedCount !== 1) {
          throw new AppError(
            "Unable to complete login",
            401,
            AUTH_ERROR_CODES.INVALID_CREDENTIALS
          );
        }
      },

      {
        readConcern: {
          level: "snapshot",
        },

        writeConcern: {
          w: "majority",
        },

        readPreference: "primary",
      }
    );
  } finally {
    await dbSession.endSession();
  }

  // Return only after the transaction commits.
  return {
    user: {
      id: String(user._id),
      name: user.name,
      email: user.email,
      role: user.role,
      status: user.status,
    },

    accessToken,

    accessTokenExpiresIn:
      env.JWT_ACCESS_EXPIRES_IN,

    refreshToken,

    refreshTokenExpiresAt: expiresAt,

    sessionId,
  };
};
const REFRESH_TRANSACTION_OPTIONS = {
  readConcern: {
    level: "snapshot",
  },

  writeConcern: {
    w: "majority",
  },

  readPreference: "primary",
};

const refreshFailure = (
  message,
  code,
  statusCode = 401
) => ({
  success: false,
  message,
  code,
  statusCode,
});

export const refreshUserSession = async (
  rawRefreshToken,
  metadata = {}
) => {
  // 1. Validate cookie presence.
  if (!rawRefreshToken) {
    throw new AppError(
      "Refresh token is required",
      401,
      AUTH_ERROR_CODES.REFRESH_TOKEN_MISSING
    );
  }

  // 2. Validate token format.
  const validation =
    refreshTokenSchema.safeParse(
      rawRefreshToken
    );

  if (!validation.success) {
    throw new AppError(
      "Invalid refresh token",
      401,
      AUTH_ERROR_CODES.INVALID_REFRESH_TOKEN
    );
  }

  // 3. Hash the incoming token.
  const incomingTokenHash =
    hashRefreshToken(validation.data);

  // Generate replacement credentials once.
  const replacementToken =
    generateRefreshToken();

  const replacementTokenHash =
    hashRefreshToken(replacementToken);

  const replacementTokenId =
    new mongoose.Types.ObjectId();

  const dbSession =
    await mongoose.startSession();

  let outcome;

  try {
    outcome = await dbSession.withTransaction(
      async () => {
        // 4. Retrieve token inside transaction.
        const storedToken =
          await findRefreshTokenByHash(
            incomingTokenHash,
            dbSession
          );

        if (!storedToken) {
          return refreshFailure(
            "Invalid refresh token",
            AUTH_ERROR_CODES.INVALID_REFRESH_TOKEN
          );
        }

        const guardResult =
  await acquireAuthMutationGuard(
    storedToken.userId,
    dbSession
  );

if (guardResult.matchedCount !== 1) {
  await revokeSessionTokens(
    storedToken.sessionId,

    TOKEN_REVOCATION_REASONS.ACCOUNT_DISABLED,

    dbSession
  );

  return refreshFailure(
    "This account is not available",
    AUTH_ERROR_CODES.ACCOUNT_DISABLED,
    403
  );
}

        // 5. Enforce absolute session expiry.
        if (
          storedToken.expiresAt.getTime() <=
          Date.now()
        ) {
          return refreshFailure(
            "Refresh token has expired",
            AUTH_ERROR_CODES.REFRESH_TOKEN_EXPIRED
          );
        }

        // 6. Detect previously revoked tokens.
        if (storedToken.revokedAt) {
          if (
            storedToken.revocationReason ===
            TOKEN_REVOCATION_REASONS.ROTATED
          ) {
            // Replay detected.
            // Revoke the affected session family.
            await revokeSessionTokens(
              storedToken.sessionId,

              TOKEN_REVOCATION_REASONS.TOKEN_REUSE,

              dbSession
            );

            return {
              ...refreshFailure(
                "Refresh token reuse detected. Please log in again.",
                AUTH_ERROR_CODES.REFRESH_TOKEN_REUSED
              ),

              securityEvent: {
                userId: String(
                  storedToken.userId
                ),

                sessionId:
                  storedToken.sessionId,
              },
            };
          }

          return refreshFailure(
            "Refresh token has been revoked",
            AUTH_ERROR_CODES.REFRESH_TOKEN_REVOKED
          );
        }

        // 7. Retrieve current account information.
        const user = await findUserById(
          storedToken.userId,
          dbSession
        );

        if (
          !user ||
          user.status !== USER_STATUS.ACTIVE
        ) {
          await revokeSessionTokens(
            storedToken.sessionId,

            TOKEN_REVOCATION_REASONS.ACCOUNT_DISABLED,

            dbSession
          );

          return refreshFailure(
            "This account is not available",
            AUTH_ERROR_CODES.ACCOUNT_DISABLED,
            403
          );
        }

        // 8. Atomically revoke the old token.
        const revokedToken =
          await revokeRefreshToken(
            storedToken._id,

            TOKEN_REVOCATION_REASONS.ROTATED,

            replacementTokenId,

            dbSession
          );

        if (!revokedToken) {
          // The token may have expired while
          // this transaction was executing.
          return refreshFailure(
            "Refresh token is no longer valid",
            AUTH_ERROR_CODES.INVALID_REFRESH_TOKEN
          );
        }

        // 9. Preserve the original session expiry.
        const expiresAt =
          storedToken.expiresAt;

        const userAgent =
          typeof metadata.userAgent === "string"
            ? metadata.userAgent.slice(
                0,
                AUTH_LIMITS.MAX_USER_AGENT_LENGTH
              )
            : storedToken.userAgent;

        // 10. Create the replacement token.
        await createRefreshTokenRecord(
          {
            _id: replacementTokenId,

            userId: storedToken.userId,

            sessionId: storedToken.sessionId,

            tokenHash: replacementTokenHash,

            expiresAt,

            userAgent,
          },

          dbSession
        );

        // 11. Generate a new access token.
        const accessToken =
          generateAccessToken(
            user,
            storedToken.sessionId
          );

        return {
          success: true,

          user: {
            id: String(user._id),
            name: user.name,
            email: user.email,
            role: user.role,
            status: user.status,
          },

          accessToken,

          accessTokenExpiresIn:
            env.JWT_ACCESS_EXPIRES_IN,

          refreshToken: replacementToken,

          refreshTokenExpiresAt: expiresAt,

          sessionId: storedToken.sessionId,
        };
      },

      REFRESH_TRANSACTION_OPTIONS
    );
  } finally {
    await dbSession.endSession();
  }

  // 12. Handle the result AFTER commit.
  if (!outcome.success) {
    if (outcome.securityEvent) {
      logger.warn(
        {
          event: "refresh_token_reuse",

          ...outcome.securityEvent,
        },

        "Refresh token reuse detected"
      );
    }

    throw new AppError(
      outcome.message,
      outcome.statusCode,
      outcome.code
    );
  }

  return outcome;
};

const SESSION_TRANSACTION_OPTIONS = {
  readConcern: {
    level: "snapshot",
  },

  writeConcern: {
    w: "majority",
  },

  readPreference: "primary",
};

const runSessionTransaction = async (
  operation
) => {
  const dbSession =
    await mongoose.startSession();

  try {
    return await dbSession.withTransaction(
      async () => {
        return operation(dbSession);
      },

      SESSION_TRANSACTION_OPTIONS
    );
  } finally {
    await dbSession.endSession();
  }
};
const assertActiveSessionForMutation = async (
  auth,
  dbSession
) => {
  const guardResult =
    await acquireAuthMutationGuard(
      auth.userId,
      dbSession
    );

  if (guardResult.matchedCount !== 1) {
    throw new AppError(
      "Authentication required",
      401,
      AUTH_ERROR_CODES.UNAUTHORIZED
    );
  }

  const user = await findUserById(
    auth.userId,
    dbSession
  );

  if (
    !user ||
    user.status !== USER_STATUS.ACTIVE
  ) {
    throw new AppError(
      "This account is not available",
      403,
      AUTH_ERROR_CODES.ACCOUNT_DISABLED
    );
  }

  const activeSession =
    await findOwnedActiveSession(
      auth.userId,
      auth.sessionId,
      dbSession
    );

  if (!activeSession) {
    throw new AppError(
      "Session is no longer active",
      401,
      AUTH_ERROR_CODES.SESSION_REVOKED
    );
  }

  return activeSession;
};

export const logoutUserSession = async (
  rawRefreshToken
) => {
  // Logout must be idempotent.
  // Missing or malformed cookies are safe
  // to treat as an already-ended session.
  const validation =
    refreshTokenSchema.safeParse(
      rawRefreshToken
    );

  if (!validation.success) {
    return;
  }

  const tokenHash =
    hashRefreshToken(validation.data);

  await runSessionTransaction(
    async (dbSession) => {
      const storedToken =
        await findRefreshTokenByHash(
          tokenHash,
          dbSession
        );

      if (!storedToken) {
        return;
      }

      if (
        storedToken.expiresAt.getTime() <=
        Date.now()
      ) {
        return;
      }

      // Serialize logout against refresh.
      await acquireAuthMutationGuard(
        storedToken.userId,
        dbSession
      );

      // A recently rotated token can still
      // identify the session family.
      await revokeOwnedSessionTokens(
        storedToken.userId,

        storedToken.sessionId,

        TOKEN_REVOCATION_REASONS.LOGOUT,

        dbSession
      );
    }
  );
};

export const logoutAllUserSessions = async (
  auth
) => {
  return runSessionTransaction(
    async (dbSession) => {
      await assertActiveSessionForMutation(
        auth,
        dbSession
      );

      const result =
        await revokeAllUserTokens(
          auth.userId,

          TOKEN_REVOCATION_REASONS.LOGOUT_ALL,

          dbSession
        );

      return {
        revokedTokenCount:
          result.modifiedCount,
      };
    }
  );
};
export const getUserSessions = async (
  auth
) => {
  const sessions =
    await findActiveUserSessions(
      auth.userId
    );

  const userObjectId =
    new mongoose.Types.ObjectId(
      auth.userId
    );

  const origins =
    await findSessionFamilyOrigins(
      userObjectId,

      sessions.map(
        (session) => session.sessionId
      )
    );

  const originMap = new Map(
    origins.map((origin) => [
      origin._id,
      origin.sessionCreatedAt,
    ])
  );

  return sessions.map((session) => ({
    sessionId: session.sessionId,

    userAgent: session.userAgent,

    isCurrent:
      session.sessionId === auth.sessionId,

    createdAt:
      originMap.get(session.sessionId) ??
      session.createdAt,

    lastRefreshedAt: session.createdAt,

    expiresAt: session.expiresAt,
  }));
};

export const revokeUserSession = async (
  auth,
  targetSessionId
) => {
  return runSessionTransaction(
    async (dbSession) => {
      await assertActiveSessionForMutation(
        auth,
        dbSession
      );

      const targetSession =
        await findOwnedActiveSession(
          auth.userId,

          targetSessionId,

          dbSession
        );

      if (!targetSession) {
        throw new AppError(
          "Session not found",
          404,
          AUTH_ERROR_CODES.SESSION_NOT_FOUND
        );
      }

      const result =
        await revokeOwnedSessionTokens(
          auth.userId,

          targetSessionId,

          TOKEN_REVOCATION_REASONS.SESSION_REVOKED,

          dbSession
        );

      if (result.modifiedCount === 0) {
        throw new AppError(
          "Session not found",
          404,
          AUTH_ERROR_CODES.SESSION_NOT_FOUND
        );
      }

      return {
        sessionId: targetSessionId,

        isCurrentSession:
          targetSessionId === auth.sessionId,
      };
    }
  );
};