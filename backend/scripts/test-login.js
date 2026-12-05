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
} from "../src/constants/auth.constants.js";

import {
  hashPassword,
} from "../src/utils/password.utils.js";

import {
  verifyAccessToken,
  hashRefreshToken,
} from "../src/utils/token.utils.js";

const endpoint = "/api/v1/auth/login";

const getRefreshCookie = (response) => {
  const cookies =
    response.headers["set-cookie"] ?? [];

  const cookie = cookies.find(
    (value) =>
      value.startsWith("refreshToken=")
  );

  assert.ok(
    cookie,
    "Refresh token cookie is missing"
  );

  const token = cookie
    .split(";")[0]
    .slice("refreshToken=".length);

  return {
    cookie,
    token: decodeURIComponent(token),
  };
};

const testLogin = async () => {
  const testId = randomUUID();

  const email =
    `login-${testId}@example.com`;

  const password = "StrongPassword@123";

  let userId;
  let connected = false;

  let failedAttempts = 0;

  const failedLogin = async (body) => {
    const response = await request(app)
      .post(endpoint)
      .send(body);

    failedAttempts += 1;

    return response;
  };

  try {
    if (env.NODE_ENV !== "development") {
      throw new Error(
        "Login test is for development only"
      );
    }

    await connectDB();

    connected = true;

    await Promise.all([
      User.init(),
      RefreshToken.init(),
    ]);

    // Create temporary account.
    const user = await User.create({
      name: "Login Test User",

      email,

      passwordHash:
        await hashPassword(password),

      status: USER_STATUS.ACTIVE,
    });

    userId = user._id;

    // 1. Successful login
    const response = await request(app)
      .post(endpoint)
      .set(
        "User-Agent",
        "AI-Trip-War-Room-Test/1.0"
      )
      .send({
        email: email.toUpperCase(),
        password,
      });

    assert.equal(response.status, 200);

    assert.equal(
      response.body.success,
      true
    );

    const data = response.body.data;

    assert.equal(data.user.email, email);

    assert.equal(data.user.role, "user");

    assert.equal(data.tokenType, "Bearer");

    assert.ok(data.accessToken);

    assert.ok(data.sessionId);

    assert.equal(
      response.headers["cache-control"],
      "no-store"
    );

    logger.info(
      "Successful login test passed"
    );

    // 2. Verify JWT signature and claims
    const decoded = verifyAccessToken(
      data.accessToken
    );

    assert.equal(
      decoded.sub,
      String(userId)
    );

    assert.equal(
      decoded.sid,
      data.sessionId
    );

    assert.equal(decoded.type, "access");

    assert.equal(decoded.role, "user");

    assert.equal(
      decoded.iss,
      env.JWT_ISSUER
    );

    assert.equal(
      decoded.aud,
      env.JWT_AUDIENCE
    );

    assert.ok(decoded.jti);

    assert.equal(
      decoded.exp - decoded.iat,

      parseInt(
        env.JWT_ACCESS_EXPIRES_IN,
        10
      ) *
        (
          env.JWT_ACCESS_EXPIRES_IN.endsWith("h")
            ? 3600
            : 60
        )
    );

    logger.info(
      "JWT verification test passed"
    );

    // 3. Reject modified JWT
    const tokenParts =
      data.accessToken.split(".");

    const signature = tokenParts[2];

    tokenParts[2] =
      (signature[0] === "A" ? "B" : "A") +
      signature.slice(1);

    assert.throws(() =>
      verifyAccessToken(
        tokenParts.join(".")
      )
    );

    logger.info(
      "JWT tampering test passed"
    );

    // 4. Verify refresh cookie
    const {
      cookie,
      token,
    } = getRefreshCookie(response);

    assert.match(
      token,
      /^[a-f0-9]{128}$/
    );

    assert.match(
      cookie,
      /;\s*HttpOnly(?:;|$)/i
    );

    assert.match(
      cookie,
      /;\s*SameSite=Strict(?:;|$)/i
    );

    assert.match(
      cookie,
      /;\s*Path=\/api\/v1\/auth(?:;|$)/
    );

    assert.match(
      cookie,
      /;\s*Max-Age=\d+/
    );

    // Development must support HTTP.
    assert.doesNotMatch(
      cookie,
      /;\s*Secure(?:;|$)/i
    );

    logger.info(
      "Refresh cookie security test passed"
    );

    // 5. Verify database session
    const storedToken =
      await RefreshToken.findOne({
        userId,

        sessionId: data.sessionId,
      }).select("+tokenHash");

    assert.ok(storedToken);

    assert.equal(
      storedToken.tokenHash,
      hashRefreshToken(token)
    );

    assert.notEqual(
      storedToken.tokenHash,
      token
    );

    assert.equal(
      storedToken.revokedAt,
      null
    );

    assert.ok(
      storedToken.expiresAt.getTime() >
        Date.now()
    );

    assert.equal(
      storedToken.userAgent,
      "AI-Trip-War-Room-Test/1.0"
    );

    logger.info(
      "Refresh token persistence test passed"
    );

    // 6. Sensitive data protection
    assert.equal(
      data.refreshToken,
      undefined
    );

    assert.equal(
      data.user.passwordHash,
      undefined
    );

    assert.equal(
      data.user.password,
      undefined
    );

    assert.ok(
      !JSON.stringify(response.body)
        .includes(token)
    );

    logger.info(
      "Sensitive response data test passed"
    );

    // 7. Verify lastLoginAt
    const updatedUser =
      await User.findById(userId).lean();

    assert.ok(
      updatedUser.lastLoginAt instanceof Date
    );

    logger.info(
      "Last login timestamp test passed"
    );

    // 8. Incorrect password
    const wrongPassword =
      await failedLogin({
        email,
        password: "WrongPassword123",
      });

    assert.equal(
      wrongPassword.status,
      401
    );

    assert.equal(
      wrongPassword.body.code,
      "INVALID_CREDENTIALS"
    );

    assert.equal(
      wrongPassword.headers["set-cookie"],
      undefined
    );

    logger.info(
      "Incorrect password test passed"
    );

    // 9. Unknown email
    const unknownEmail =
      await failedLogin({
        email:
          `unknown-${testId}@example.com`,

        password,
      });

    assert.equal(
      unknownEmail.status,
      401
    );

    assert.equal(
      unknownEmail.body.code,
      wrongPassword.body.code
    );

    assert.equal(
      unknownEmail.body.message,
      wrongPassword.body.message
    );

    logger.info(
      "Unknown email test passed"
    );

    // 10. Suspended account
    await User.updateOne(
      { _id: userId },

      {
        $set: {
          status: USER_STATUS.SUSPENDED,
        },
      }
    );

    const suspended =
      await failedLogin({
        email,
        password,
      });

    assert.equal(suspended.status, 403);

    assert.equal(
      suspended.body.code,
      "ACCOUNT_DISABLED"
    );

    logger.info(
      "Suspended account test passed"
    );

    // 11. Deactivated account
    await User.updateOne(
      { _id: userId },

      {
        $set: {
          status: USER_STATUS.DEACTIVATED,
        },
      }
    );

    const deactivated =
      await failedLogin({
        email,
        password,
      });

    assert.equal(
      deactivated.status,
      403
    );

    assert.equal(
      deactivated.body.code,
      "ACCOUNT_DISABLED"
    );

    logger.info(
      "Deactivated account test passed"
    );

    // Restore account.
    await User.updateOne(
      { _id: userId },

      {
        $set: {
          status: USER_STATUS.ACTIVE,
        },
      }
    );

    // 12. Invalid request
    const invalid =
      await failedLogin({
        email: "invalid-email",
      });

    assert.equal(invalid.status, 400);

    logger.info(
      "Login validation test passed"
    );

    // 13. Unauthorized role injection
    const roleInjection =
      await failedLogin({
        email,
        password,
        role: "admin",
      });

    assert.equal(
      roleInjection.status,
      400
    );

    logger.info(
      "Role injection test passed"
    );

    // 14. Failed logins must not create sessions
    assert.equal(
      await RefreshToken.countDocuments({
        userId,
      }),
      1
    );

    logger.info(
      "Failed login persistence test passed"
    );

    // 15. Multiple login sessions
    const secondLogin =
      await request(app)
        .post(endpoint)
        .send({
          email,
          password,
        });

    assert.equal(
      secondLogin.status,
      200
    );

    const secondData =
      secondLogin.body.data;

    const secondCookie =
      getRefreshCookie(secondLogin);

    assert.notEqual(
      secondData.sessionId,
      data.sessionId
    );

    assert.notEqual(
      secondData.accessToken,
      data.accessToken
    );

    assert.notEqual(
      secondCookie.token,
      token
    );

    assert.equal(
      await RefreshToken.countDocuments({
        userId,
      }),
      2
    );

    logger.info(
      "Multiple login sessions test passed"
    );

    // 16. Rate limiting
    while (
      failedAttempts <
      AUTH_LIMITS.LOGIN_RATE_LIMIT
    ) {
      const failure =
        await failedLogin({
          email,
          password: "WrongPassword123",
        });

      assert.equal(
        failure.status,
        401
      );
    }

    const limited =
      await request(app)
        .post(endpoint)
        .send({
          email,
          password,
        });

    assert.equal(limited.status, 429);

    assert.equal(
      limited.body.code,
      "RATE_LIMIT_EXCEEDED"
    );

    assert.equal(
      await RefreshToken.countDocuments({
        userId,
      }),
      2
    );

    logger.info(
      "Login rate limiting test passed"
    );

    logger.info(
      "All login integration tests passed"
    );
  } catch (error) {
    logger.error(
      { err: error },
      "Login integration test failed"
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

await testLogin();