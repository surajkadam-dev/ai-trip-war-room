import mongoose from "mongoose";

import {
  USER_STATUS,
} from "../constants/user.constants.js";

import {
  AUTH_ERROR_CODES,
} from "../constants/auth.constants.js";

import {
  AppError,
} from "../utils/app-error.js";

import {
  asyncHandler,
} from "../utils/async-handler.js";

import {
  verifyAccessToken,
} from "../utils/token.utils.js";

import {
  findUserById,
} from "../modules/user/user.repository.js";

import {
  findOwnedActiveSession,
} from "../modules/auth/refresh-token.repository.js";

const SESSION_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const requireAuth = asyncHandler(
  async (req, res, next) => {
    const authorization =
      req.get("authorization");

    // 1. Extract Bearer token.
    const match = authorization?.match(
      /^Bearer\s+(\S+)$/i
    );

    if (!match) {
      throw new AppError(
        "Authentication required",
        401,
        AUTH_ERROR_CODES.UNAUTHORIZED
      );
    }

    const accessToken = match[1];

    let decoded;

    // 2. Verify JWT signature and expiry.
    try {
      decoded = verifyAccessToken(
        accessToken
      );
    } catch (error) {
      if (
        error.name === "TokenExpiredError"
      ) {
        throw new AppError(
          "Access token has expired",
          401,
          AUTH_ERROR_CODES.TOKEN_EXPIRED
        );
      }

      throw new AppError(
        "Invalid access token",
        401,
        AUTH_ERROR_CODES.INVALID_TOKEN
      );
    }

    // 3. Validate token claims.
    if (
      typeof decoded.sub !== "string" ||
      !mongoose.isObjectIdOrHexString(
        decoded.sub
      ) ||
      typeof decoded.sid !== "string" ||
      !SESSION_ID_PATTERN.test(decoded.sid)
    ) {
      throw new AppError(
        "Invalid access token claims",
        401,
        AUTH_ERROR_CODES.INVALID_TOKEN
      );
    }

    // 4. Retrieve current account and session.
    const [user, session] =
      await Promise.all([
        findUserById(decoded.sub),

        findOwnedActiveSession(
          decoded.sub,
          decoded.sid
        ),
      ]);

    if (!user) {
      throw new AppError(
        "Authentication required",
        401,
        AUTH_ERROR_CODES.UNAUTHORIZED
      );
    }

    // 5. Validate current account status.
    if (user.status !== USER_STATUS.ACTIVE) {
      throw new AppError(
        "This account is not available",
        403,
        AUTH_ERROR_CODES.ACCOUNT_DISABLED
      );
    }

    // 6. Verify that the session remains active.
    if (!session) {
      throw new AppError(
        "Session is no longer active",
        401,
        AUTH_ERROR_CODES.SESSION_REVOKED
      );
    }

    // 7. Attach trusted authentication context.
    req.auth = Object.freeze({
      userId: String(user._id),

      sessionId: decoded.sid,

      role: user.role,

      tokenId: decoded.jti,
    });

    next();
  }
);