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
  TOKEN_REVOCATION_REASONS,
} from "../src/constants/auth.constants.js";

import {
  hashPassword,
} from "../src/utils/password.utils.js";

import {
  generateRefreshToken,
  generateSessionId,
  generateAccessToken,
  hashRefreshToken,
} from "../src/utils/token.utils.js";

const BASE = "/api/v1/auth";

const origin =
  new URL(env.CLIENT_URL).origin;

const password = "StrongPassword@123";

const getRefreshCookie = (response) => {
  const cookie = (
    response.headers["set-cookie"] ?? []
  ).find((value) =>
    value.startsWith("refreshToken=")
  );

  assert.ok(
    cookie,
    "Refresh cookie missing"
  );

  return decodeURIComponent(
    cookie
      .split(";")[0]
      .slice("refreshToken=".length)
  );
};

const assertCookieCleared = (
  response
) => {
  assert.equal(
    getRefreshCookie(response),
    ""
  );
};

const login = async (email) => {
  const response = await request(app)
    .post(`${BASE}/login`)
    .set("Origin", origin)
    .set(
      "User-Agent",
      "Session-Integration-Test/1.0"
    )
    .send({
      email,
      password,
    });

  assert.equal(response.status, 200);

  return {
    ...response.body.data,

    refreshToken:
      getRefreshCookie(response),
  };
};

const listSessions = (accessToken) => {
  const req = request(app)
    .get(`${BASE}/sessions`);

  if (accessToken) {
    req.set(
      "Authorization",
      `Bearer ${accessToken}`
    );
  }

  return req;
};

const logout = (refreshToken) => {
  const req = request(app)
    .post(`${BASE}/logout`)
    .set("Origin", origin);

  if (refreshToken !== undefined) {
    req.set(
      "Cookie",
      `refreshToken=${refreshToken}`
    );
  }

  return req.send({});
};

const logoutAll = (accessToken) => {
  return request(app)
    .post(`${BASE}/logout-all`)
    .set("Origin", origin)
    .set(
      "Authorization",
      `Bearer ${accessToken}`
    )
    .send({});
};

const revokeSession = (
  accessToken,
  sessionId
) => {
  return request(app)
    .delete(
      `${BASE}/sessions/${sessionId}`
    )
    .set("Origin", origin)
    .set(
      "Authorization",
      `Bearer ${accessToken}`
    );
};

const refresh = (refreshToken) => {
  return request(app)
    .post(`${BASE}/refresh`)
    .set("Origin", origin)
    .set(
      "Cookie",
      `refreshToken=${refreshToken}`
    )
    .send({});
};

const countActiveTokens = (
  sessionId
) => {
  return RefreshToken.countDocuments({
    sessionId,

    revokedAt: null,

    expiresAt: {
      $gt: new Date(),
    },
  });
};

const assertSessionRevoked = async (
  session
) => {
  assert.equal(
    await countActiveTokens(
      session.sessionId
    ),
    0
  );

  const access =
    await listSessions(
      session.accessToken
    );

  assert.equal(access.status, 401);

  assert.equal(
    access.body.code,
    "SESSION_REVOKED"
  );
};

const testSessions = async () => {
  const testId = randomUUID();

  const emailA =
    `session-a-${testId}@example.com`;

  const emailB =
    `session-b-${testId}@example.com`;

  const createdUserIds = [];

  let connected = false;

  try {
    if (env.NODE_ENV !== "development") {
      throw new Error(
        "Session tests are for development only"
      );
    }

    await connectDB();

    connected = true;

    await Promise.all([
      User.init(),
      RefreshToken.init(),
    ]);

    const passwordHash =
      await hashPassword(password);

    const userA = await User.create({
      name: "Session Test User A",

      email: emailA,

      passwordHash,

      status: USER_STATUS.ACTIVE,
    });

    createdUserIds.push(userA._id);

    const userB = await User.create({
      name: "Session Test User B",

      email: emailB,

      passwordHash,

      status: USER_STATUS.ACTIVE,
    });

    createdUserIds.push(userB._id);

    const sessionA1 =
      await login(emailA);

    const sessionA2 =
      await login(emailA);

    const sessionB1 =
      await login(emailB);

    // 1. Authentication required.

    const unauthorized =
      await listSessions();

    assert.equal(
      unauthorized.status,
      401
    );

    assert.equal(
      unauthorized.body.code,
      "UNAUTHORIZED"
    );

    logger.info(
      "Missing access token test passed"
    );

    // 2. Invalid JWT.

    const invalidToken =
      await listSessions("invalid-jwt");

    assert.equal(
      invalidToken.status,
      401
    );

    assert.equal(
      invalidToken.body.code,
      "INVALID_TOKEN"
    );

    logger.info(
      "Invalid JWT test passed"
    );

    // 3. List owned sessions.

    const sessionsResponse =
      await listSessions(
        sessionA1.accessToken
      );

    assert.equal(
      sessionsResponse.status,
      200
    );

    const sessions =
      sessionsResponse.body.data.sessions;

    assert.equal(sessions.length, 2);

    assert.equal(
      sessionsResponse.body.data.total,
      2
    );

    assert.deepEqual(
      sessions
        .map((session) =>
          session.sessionId
        )
        .sort(),

      [
        sessionA1.sessionId,
        sessionA2.sessionId,
      ].sort()
    );

    assert.equal(
      sessions.find(
        (session) =>
          session.sessionId ===
          sessionA1.sessionId
      ).isCurrent,
      true
    );

    assert.equal(
      sessions.find(
        (session) =>
          session.sessionId ===
          sessionA2.sessionId
      ).isCurrent,
      false
    );

    logger.info(
      "Owned session listing test passed"
    );

    // 4. Sensitive data protection.

    for (const session of sessions) {
      assert.equal(
        session.tokenHash,
        undefined
      );

      assert.equal(
        session.refreshToken,
        undefined
      );

      assert.equal(
        session._id,
        undefined
      );

      assert.equal(
        session.userId,
        undefined
      );
    }

    assert.equal(
      sessionsResponse.headers[
        "cache-control"
      ],
      "no-store"
    );

    logger.info(
      "Session data protection test passed"
    );

    // 5. IDOR protection.

    const foreignSession =
      await revokeSession(
        sessionA1.accessToken,

        sessionB1.sessionId
      );

    assert.equal(
      foreignSession.status,
      404
    );

    assert.equal(
      foreignSession.body.code,
      "SESSION_NOT_FOUND"
    );

    assert.equal(
      await countActiveTokens(
        sessionB1.sessionId
      ),
      1
    );

    logger.info(
      "Cross-user IDOR protection test passed"
    );

    // 6. Invalid session ID.

    const invalidSessionId =
      await revokeSession(
        sessionA1.accessToken,

        "invalid-session-id"
      );

    assert.equal(
      invalidSessionId.status,
      400
    );

    logger.info(
      "Session ID validation test passed"
    );

    // 7. Revoke another device.

    const revoked =
      await revokeSession(
        sessionA1.accessToken,

        sessionA2.sessionId
      );

    assert.equal(revoked.status, 204);

    assert.equal(
      revoked.headers["set-cookie"],
      undefined
    );

    await assertSessionRevoked(
      sessionA2
    );

    const revokedRecord =
      await RefreshToken.findOne({
        tokenHash: hashRefreshToken(
          sessionA2.refreshToken
        ),
      }).lean();

    assert.equal(
      revokedRecord.revocationReason,

      TOKEN_REVOCATION_REASONS.SESSION_REVOKED
    );

    assert.equal(
      await countActiveTokens(
        sessionA1.sessionId
      ),
      1
    );

    logger.info(
      "Individual device revocation test passed"
    );

    // 8. Revoked session cannot refresh.

    const revokedRefresh =
      await refresh(
        sessionA2.refreshToken
      );

    assert.equal(
      revokedRefresh.status,
      401
    );

    assert.equal(
      revokedRefresh.body.code,
      "REFRESH_TOKEN_REVOKED"
    );

    logger.info(
      "Revoked refresh token test passed"
    );

    // 9. Session creation time survives rotation.

    const beforeRotation =
      await listSessions(
        sessionA1.accessToken
      );

    const originalSession =
      beforeRotation.body.data.sessions.find(
        (session) =>
          session.sessionId ===
          sessionA1.sessionId
      );

    const rotation =
      await refresh(
        sessionA1.refreshToken
      );

    assert.equal(rotation.status, 200);

    const rotatedA1 = {
      ...rotation.body.data,

      refreshToken:
        getRefreshCookie(rotation),
    };

    const afterRotation =
      await listSessions(
        rotatedA1.accessToken
      );

    const rotatedSession =
      afterRotation.body.data.sessions.find(
        (session) =>
          session.sessionId ===
          sessionA1.sessionId
      );

    assert.equal(
      rotatedSession.createdAt,
      originalSession.createdAt
    );

    assert.equal(
      rotatedSession.expiresAt,
      originalSession.expiresAt
    );

    assert.ok(
      Date.parse(
        rotatedSession.lastRefreshedAt
      ) >=
      Date.parse(
        originalSession.lastRefreshedAt
      )
    );

    logger.info(
      "Session metadata rotation test passed"
    );

    // 10. Logout using the previous cookie.
    // This also revokes its replacement.

    const logoutResponse =
      await logout(
        sessionA1.refreshToken
      );

    assert.equal(
      logoutResponse.status,
      204
    );

    assertCookieCleared(
      logoutResponse
    );

    await assertSessionRevoked(
      rotatedA1
    );

    const rotatedRecord =
      await RefreshToken.findOne({
        tokenHash: hashRefreshToken(
          rotatedA1.refreshToken
        ),
      }).lean();

    assert.equal(
      rotatedRecord.revocationReason,

      TOKEN_REVOCATION_REASONS.LOGOUT
    );

    logger.info(
      "Session-family logout test passed"
    );

    // 11. Idempotent logout.

    for (const token of [
      rotatedA1.refreshToken,
      undefined,
      "invalid-token",
      generateRefreshToken(),
    ]) {
      const response =
        await logout(token);

      assert.equal(
        response.status,
        204
      );

      assertCookieCleared(response);
    }

    logger.info(
      "Idempotent logout test passed"
    );

    // 12. Logout all devices.

    const sessionA3 =
      await login(emailA);

    const sessionA4 =
      await login(emailA);

    const logoutAllResponse =
      await logoutAll(
        sessionA3.accessToken
      );

    assert.equal(
      logoutAllResponse.status,
      204
    );

    assertCookieCleared(
      logoutAllResponse
    );

    await assertSessionRevoked(
      sessionA3
    );

    await assertSessionRevoked(
      sessionA4
    );

    const allRecord =
      await RefreshToken.findOne({
        tokenHash: hashRefreshToken(
          sessionA4.refreshToken
        ),
      }).lean();

    assert.equal(
      allRecord.revocationReason,

      TOKEN_REVOCATION_REASONS.LOGOUT_ALL
    );

    assert.equal(
      (
        await listSessions(
          sessionB1.accessToken
        )
      ).status,
      200
    );

    logger.info(
      "Logout-all and account isolation test passed"
    );

    // 13. Revoke current session.

    const selfSession =
      await login(emailA);

    const selfRevoke =
      await revokeSession(
        selfSession.accessToken,

        selfSession.sessionId
      );

    assert.equal(
      selfRevoke.status,
      204
    );

    assertCookieCleared(selfRevoke);

    await assertSessionRevoked(
      selfSession
    );

    logger.info(
      "Current session revocation test passed"
    );

    // 14. Untrusted logout origin.

    const originSession =
      await login(emailA);

    const untrustedOrigin =
      await request(app)
        .post(`${BASE}/logout`)
        .set(
          "Origin",
          "https://untrusted.example"
        )
        .set(
          "Cookie",
          `refreshToken=${originSession.refreshToken}`
        )
        .send({});

    assert.equal(
      untrustedOrigin.status,
      403
    );

    assert.equal(
      untrustedOrigin.body.code,
      "INVALID_ORIGIN"
    );

    assert.equal(
      await countActiveTokens(
        originSession.sessionId
      ),
      1
    );

    logger.info(
      "Logout origin protection test passed"
    );

    // 15. Concurrent refresh and logout.

    const raceSession =
      await login(emailA);

    const [
      raceRefresh,
      raceLogout,
    ] = await Promise.all([
      refresh(
        raceSession.refreshToken
      ),

      logout(
        raceSession.refreshToken
      ),
    ]);

    assert.equal(
      raceLogout.status,
      204
    );

    assert.ok(
      [200, 401].includes(
        raceRefresh.status
      )
    );

    await assertSessionRevoked(
      raceSession
    );

    if (raceRefresh.status === 200) {
      const replacementToken =
        getRefreshCookie(
          raceRefresh
        );

      const replacementAttempt =
        await refresh(
          replacementToken
        );

      assert.equal(
        replacementAttempt.status,
        401
      );
    }

    logger.info(
      "Concurrent logout and refresh test passed"
    );

    // 16. Concurrent refresh and logout-all.

    const raceAllA =
      await login(emailA);

    const raceAllB =
      await login(emailA);

    const [
      allRaceRefresh,
      allRaceLogout,
    ] = await Promise.all([
      refresh(
        raceAllB.refreshToken
      ),

      logoutAll(
        raceAllA.accessToken
      ),
    ]);

    assert.equal(
      allRaceLogout.status,
      204
    );

    assert.ok(
      [200, 401].includes(
        allRaceRefresh.status
      )
    );

    assert.equal(
      await RefreshToken.countDocuments({
        userId: userA._id,

        revokedAt: null,

        expiresAt: {
          $gt: new Date(),
        },
      }),

      0
    );

    if (
      allRaceRefresh.status === 200
    ) {
      const replacementAttempt =
        await refresh(
          getRefreshCookie(
            allRaceRefresh
          )
        );

      assert.equal(
        replacementAttempt.status,
        401
      );
    }

    logger.info(
      "Concurrent logout-all and refresh test passed"
    );

    // 17. Expired session with valid JWT.

    const expiredSessionId =
      generateSessionId();

    await RefreshToken.create({
      userId: userA._id,

      sessionId: expiredSessionId,

      tokenHash: hashRefreshToken(
        generateRefreshToken()
      ),

      expiresAt:
        new Date(Date.now() - 60000),
    });

    const validJwtForExpiredSession =
      generateAccessToken(
        userA,
        expiredSessionId
      );

    const expiredResponse =
      await listSessions(
        validJwtForExpiredSession
      );

    assert.equal(
      expiredResponse.status,
      401
    );

    assert.equal(
      expiredResponse.body.code,
      "SESSION_REVOKED"
    );

    logger.info(
      "Absolute session expiry test passed"
    );

    // 18. Suspended account protection.

    const suspendedSession =
      await login(emailA);

    await User.updateOne(
      {
        _id: userA._id,
      },

      {
        $set: {
          status: USER_STATUS.SUSPENDED,
        },
      }
    );

    const suspendedResponse =
      await listSessions(
        suspendedSession.accessToken
      );

    assert.equal(
      suspendedResponse.status,
      403
    );

    assert.equal(
      suspendedResponse.body.code,
      "ACCOUNT_DISABLED"
    );

    logger.info(
      "Suspended account protection test passed"
    );

    // 19. Other user's session remains active.

    const finalUserB =
      await listSessions(
        sessionB1.accessToken
      );

    assert.equal(
      finalUserB.status,
      200
    );

    assert.equal(
      finalUserB.body.data.total,
      1
    );

    logger.info(
      "Final account isolation test passed"
    );

    logger.info(
      "All session management integration tests passed"
    );
  } catch (error) {
    logger.error(
      {
        errorName: error.name,
        errorCode: error.code,
        message: error.message,
      },

      "Session management integration tests failed"
    );

    process.exitCode = 1;
  } finally {
    if (connected) {
      try {
        if (createdUserIds.length > 0) {
          await RefreshToken.deleteMany({
            userId: {
              $in: createdUserIds,
            },
          });

          await User.deleteMany({
            _id: {
              $in: createdUserIds,
            },
          });
        }
      } finally {
        await disconnectDB();
      }
    }
  }
};

await testSessions();