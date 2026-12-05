import assert from "node:assert/strict";

import { randomUUID } from "node:crypto";

import request from "supertest";

import app from "../src/app.js";

import {
  connectDB,
  disconnectDB,
} from "../src/config/database.js";

import { env } from "../src/config/env.js";

import logger from "../src/config/logger.js";

import {
  User,
} from "../src/modules/user/user.model.js";

import {
  RefreshToken,
} from "../src/modules/auth/refresh-token.model.js";

import {
  USER_STATUS,
} from "../src/constants/user.constants.js";

import {
  AUTH_LIMITS,
  TOKEN_REVOCATION_REASONS,
} from "../src/constants/auth.constants.js";

import {
  hashPassword,
} from "../src/utils/password.utils.js";

import {
  generateRefreshToken,
  generateSessionId,
  hashRefreshToken,
  verifyAccessToken,
} from "../src/utils/token.utils.js";

const LOGIN_ENDPOINT =
  "/api/v1/auth/login";

const REFRESH_ENDPOINT =
  "/api/v1/auth/refresh";

const getRefreshCookie = (response) => {
  const cookie = (
    response.headers["set-cookie"] ?? []
  ).find((value) =>
    value.startsWith("refreshToken=")
  );

  assert.ok(
    cookie,
    "Refresh cookie is missing"
  );

  const token = decodeURIComponent(
    cookie
      .split(";")[0]
      .slice("refreshToken=".length)
  );

  return {
    cookie,
    token,
  };
};

const refreshRequest = (token) => {
  const req = request(app)
    .post(REFRESH_ENDPOINT)
    .set("Origin", env.CLIENT_URL);

  if (token !== undefined) {
    req.set(
      "Cookie",
      `refreshToken=${token}`
    );
  }

  return req.send({});
};

const testRefresh = async () => {
  const testId = randomUUID();

  const email =
    `refresh-${testId}@example.com`;

  const password = "StrongPassword@123";

  let userId;
  let connected = false;
  let refreshRequests = 0;

  const sendRefresh = (token) => {
    refreshRequests += 1;

    return refreshRequest(token);
  };

  const login = async () => {
    const response = await request(app)
      .post(LOGIN_ENDPOINT)
      .send({
        email,
        password,
      });

    assert.equal(response.status, 200);

    return {
      ...response.body.data,

      refreshToken:
        getRefreshCookie(response).token,
    };
  };

  try {
    if (env.NODE_ENV !== "development") {
      throw new Error(
        "Refresh tests are for development only"
      );
    }

    await connectDB();

    connected = true;

    await Promise.all([
      User.init(),
      RefreshToken.init(),
    ]);

    const user = await User.create({
      name: "Refresh Test User",

      email,

      passwordHash:
        await hashPassword(password),

      status: USER_STATUS.ACTIVE,
    });

    userId = user._id;

    // Create first session.
    const firstLogin = await login();

    const originalToken =
      firstLogin.refreshToken;

    const originalRecord =
      await RefreshToken.findOne({
        tokenHash:
          hashRefreshToken(originalToken),
      }).lean();

    assert.ok(originalRecord);

    // 1. Successful token rotation.
    const firstRefresh =
      await sendRefresh(originalToken);

    assert.equal(
      firstRefresh.status,
      200
    );

    const replacement =
      getRefreshCookie(firstRefresh);

    assert.notEqual(
      replacement.token,
      originalToken
    );

    assert.notEqual(
      firstRefresh.body.data.accessToken,
      firstLogin.accessToken
    );

    assert.equal(
      firstRefresh.body.data.sessionId,
      firstLogin.sessionId
    );

    logger.info(
      "Successful refresh rotation test passed"
    );

    // 2. Verify new JWT.
    const decoded = verifyAccessToken(
      firstRefresh.body.data.accessToken
    );

    assert.equal(
      decoded.sub,
      String(userId)
    );

    assert.equal(
      decoded.sid,
      firstLogin.sessionId
    );

    logger.info(
      "Refreshed JWT verification test passed"
    );

    // 3. Verify original token revocation.
    const revokedOriginal =
      await RefreshToken.findById(
        originalRecord._id
      ).lean();

    assert.ok(revokedOriginal.revokedAt);

    assert.equal(
      revokedOriginal.revocationReason,
      TOKEN_REVOCATION_REASONS.ROTATED
    );

    const replacementRecord =
      await RefreshToken.findOne({
        tokenHash:
          hashRefreshToken(replacement.token),
      }).lean();

    assert.ok(replacementRecord);

    assert.equal(
      String(
        revokedOriginal.replacedByTokenId
      ),

      String(replacementRecord._id)
    );

    assert.equal(
      replacementRecord.revokedAt,
      null
    );

    logger.info(
      "Token revocation and replacement link test passed"
    );

    // 4. Verify fixed session expiry.
    assert.equal(
      replacementRecord.expiresAt.getTime(),

      originalRecord.expiresAt.getTime()
    );

    logger.info(
      "Fixed session expiry test passed"
    );

    // 5. Verify cookie security.
    assert.match(
      replacement.cookie,
      /;\s*HttpOnly(?:;|$)/i
    );

    assert.match(
      replacement.cookie,
      /;\s*SameSite=Strict(?:;|$)/i
    );

    assert.match(
      replacement.cookie,
      /;\s*Path=\/api\/v1\/auth(?:;|$)/
    );

    assert.equal(
      firstRefresh.headers["cache-control"],
      "no-store"
    );

    assert.equal(
      firstRefresh.body.data.refreshToken,
      undefined
    );

    logger.info(
      "Refresh cookie security test passed"
    );

    // 6. Second successful rotation.
    const secondRefresh =
      await sendRefresh(replacement.token);

    assert.equal(
      secondRefresh.status,
      200
    );

    const latestToken =
      getRefreshCookie(secondRefresh).token;

    assert.notEqual(
      latestToken,
      replacement.token
    );

    assert.equal(
      await RefreshToken.countDocuments({
        sessionId: firstLogin.sessionId,
        revokedAt: null,
      }),

      1
    );

    logger.info(
      "Multiple rotation test passed"
    );

    // Create an independent device session.
    const independentLogin =
      await login();

    // 7. Replay the original token.
    const reuse =
      await sendRefresh(originalToken);

    assert.equal(reuse.status, 401);

    assert.equal(
      reuse.body.code,
      "REFRESH_TOKEN_REUSED"
    );

    assert.equal(
      await RefreshToken.countDocuments({
        sessionId: firstLogin.sessionId,
        revokedAt: null,
      }),

      0
    );

    const latestRecord =
      await RefreshToken.findOne({
        tokenHash:
          hashRefreshToken(latestToken),
      }).lean();

    assert.equal(
      latestRecord.revocationReason,
      TOKEN_REVOCATION_REASONS.TOKEN_REUSE
    );

    assert.match(
      getRefreshCookie(reuse).cookie,
      /^refreshToken=;/
    );

    logger.info(
      "Token reuse detection test passed"
    );

    // 8. Reject latest token after replay.
    const revokedAttempt =
      await sendRefresh(latestToken);

    assert.equal(
      revokedAttempt.status,
      401
    );

    assert.equal(
      revokedAttempt.body.code,
      "REFRESH_TOKEN_REVOKED"
    );

    logger.info(
      "Session-family revocation test passed"
    );

    // 9. Independent session remains active.
    const independentRefresh =
      await sendRefresh(
        independentLogin.refreshToken
      );

    assert.equal(
      independentRefresh.status,
      200
    );

    const independentLatest =
      getRefreshCookie(
        independentRefresh
      ).token;

    logger.info(
      "Independent session isolation test passed"
    );

    // 10. Missing refresh cookie.
    const missing =
      await sendRefresh();

    assert.equal(missing.status, 401);

    assert.equal(
      missing.body.code,
      "REFRESH_TOKEN_MISSING"
    );

    logger.info(
      "Missing cookie test passed"
    );

    // 11. Malformed refresh token.
    const malformed =
      await sendRefresh("invalid-token");

    assert.equal(
      malformed.status,
      401
    );

    assert.equal(
      malformed.body.code,
      "INVALID_REFRESH_TOKEN"
    );

    logger.info(
      "Malformed refresh token test passed"
    );

    // 12. Unknown refresh token.
    const unknown =
      await sendRefresh(
        generateRefreshToken()
      );

    assert.equal(unknown.status, 401);

    assert.equal(
      unknown.body.code,
      "INVALID_REFRESH_TOKEN"
    );

    logger.info(
      "Unknown refresh token test passed"
    );

    // 13. Expired token.
    const expiredToken =
      generateRefreshToken();

    await RefreshToken.create({
      userId,

      sessionId: generateSessionId(),

      tokenHash:
        hashRefreshToken(expiredToken),

      expiresAt:
        new Date(Date.now() - 60000),
    });

    const expired =
      await sendRefresh(expiredToken);

    assert.equal(expired.status, 401);

    // MongoDB TTL may already have removed it.
    assert.ok(
      [
        "REFRESH_TOKEN_EXPIRED",
        "INVALID_REFRESH_TOKEN",
      ].includes(expired.body.code)
    );

    logger.info(
      "Expired refresh token test passed"
    );

    // 14. Suspended account.
    await User.updateOne(
      { _id: userId },

      {
        $set: {
          status: USER_STATUS.SUSPENDED,
        },
      }
    );

    const suspended =
      await sendRefresh(independentLatest);

    assert.equal(suspended.status, 403);

    assert.equal(
      suspended.body.code,
      "ACCOUNT_DISABLED"
    );

    assert.equal(
      await RefreshToken.countDocuments({
        sessionId:
          independentLogin.sessionId,

        revokedAt: null,
      }),

      0
    );

    await User.updateOne(
      { _id: userId },

      {
        $set: {
          status: USER_STATUS.ACTIVE,
        },
      }
    );

    logger.info(
      "Suspended account refresh test passed"
    );

    // 15. Untrusted browser origin.
    const originLogin = await login();

    refreshRequests += 1;

    const invalidOrigin =
      await request(app)
        .post(REFRESH_ENDPOINT)
        .set(
          "Origin",
          "https://untrusted.example"
        )
        .set(
          "Cookie",
          `refreshToken=${originLogin.refreshToken}`
        )
        .send({});

    assert.equal(
      invalidOrigin.status,
      403
    );

    assert.equal(
      invalidOrigin.body.code,
      "INVALID_ORIGIN"
    );

    logger.info(
      "Origin protection test passed"
    );

    // 16. Reject refresh token in JSON body.
    refreshRequests += 1;

    const bodyToken =
      await request(app)
        .post(REFRESH_ENDPOINT)
        .send({
          refreshToken:
            originLogin.refreshToken,
        });

    assert.equal(bodyToken.status, 400);

    logger.info(
      "Cookie-only token validation test passed"
    );

    // 17. Concurrent refresh requests.
    const concurrentLogin =
      await login();

    const concurrentResults =
      await Promise.all([
        sendRefresh(
          concurrentLogin.refreshToken
        ),

        sendRefresh(
          concurrentLogin.refreshToken
        ),
      ]);

    const statuses =
      concurrentResults
        .map((result) => result.status)
        .sort((a, b) => a - b);

    assert.deepEqual(
      statuses,
      [200, 401]
    );

    const failedConcurrent =
      concurrentResults.find(
        (result) => result.status === 401
      );

    assert.equal(
      failedConcurrent.body.code,
      "REFRESH_TOKEN_REUSED"
    );

    assert.equal(
      await RefreshToken.countDocuments({
        sessionId:
          concurrentLogin.sessionId,

        revokedAt: null,
      }),

      0
    );

    logger.info(
      "Concurrent refresh protection test passed"
    );

    // 18. Verify partial unique index.
    const indexLogin = await login();

    await assert.rejects(
      RefreshToken.create({
        userId,

        sessionId:
          indexLogin.sessionId,

        tokenHash: hashRefreshToken(
          generateRefreshToken()
        ),

        expiresAt:
          new Date(Date.now() + 60000),
      }),

      (error) => error.code === 11000
    );

    logger.info(
      "Unique active token index test passed"
    );

    // 19. Verify refresh rate limiting.
    while (
      refreshRequests <
      AUTH_LIMITS.REFRESH_RATE_LIMIT
    ) {
      const response =
        await sendRefresh();

      assert.equal(
        response.status,
        401
      );
    }

    const limited =
      await sendRefresh();

    assert.equal(limited.status, 429);

    assert.equal(
      limited.body.code,
      "RATE_LIMIT_EXCEEDED"
    );

    logger.info(
      "Refresh rate limiting test passed"
    );

    logger.info(
      "All refresh token integration tests passed"
    );
  } catch (error) {
    logger.error(
      {
        errorName: error.name,
        errorCode: error.code,
        message: error.message,
      },

      "Refresh token integration tests failed"
    );

    process.exitCode = 1;
  } finally {
    if (connected) {
      try {
        if (userId) {
          await RefreshToken.deleteMany({
            userId,
          });

          await User.deleteOne({
            _id: userId,
          });
        }
      } finally {
        await disconnectDB();
      }
    }
  }
};

await testRefresh();