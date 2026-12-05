import assert from "node:assert/strict";
import bcrypt from "bcryptjs";
import { randomUUID } from "node:crypto";

import {
  connectDB,
  disconnectDB,
} from "../src/config/database.js";

import { env } from "../src/config/env.js";
import logger from "../src/config/logger.js";

import { User } from "../src/modules/user/user.model.js";

import { RefreshToken } from
  "../src/modules/auth/refresh-token.model.js";

import {
  createRefreshTokenRecord,
  findRefreshTokenByHash,
  revokeRefreshToken,
} from "../src/modules/auth/refresh-token.repository.js";

import {
  generateSessionId,
  generateRefreshToken,
  hashRefreshToken,
  getRefreshTokenExpiry,
  generateAccessToken,
  verifyAccessToken,
} from "../src/utils/token.utils.js";

const testRefreshToken = async () => {
  let userId;

  try {
    if (env.NODE_ENV !== "development") {
      throw new Error(
        "This script is for development only"
      );
    }

    await connectDB();

    await Promise.all([
      User.init(),
      RefreshToken.init(),
    ]);

    // Create temporary user
    const user = await User.create({
      name: "Token Test User",
      email: `token-${randomUUID()}@example.com`,
      passwordHash: await bcrypt.hash(
        "TestPassword@123",
        12
      ),
    });

    userId = user._id;

    // Generate session and tokens
    const sessionId = generateSessionId();

    const rawToken = generateRefreshToken();

    const tokenHash = hashRefreshToken(rawToken);

    const accessToken = generateAccessToken(
      user,
      sessionId
    );

    // Test JWT verification
    const decoded = verifyAccessToken(accessToken);

    assert.equal(
      decoded.sub,
      user._id.toString()
    );

    assert.equal(decoded.sid, sessionId);

    logger.info("Access token verification passed");

    // Store hashed refresh token
    const record = await createRefreshTokenRecord({
      userId: user._id,
      sessionId,
      tokenHash,
      expiresAt: getRefreshTokenExpiry(),
      userAgent: "Development test script",
    });

    logger.info("Refresh token created successfully");

    // Verify token lookup
    const found = await findRefreshTokenByHash(
      tokenHash
    );

    assert.ok(found);

    assert.equal(
      found._id.toString(),
      record._id.toString()
    );

    assert.equal(found.revokedAt, null);

    assert.ok(found.expiresAt > new Date());

    // Verify hash is hidden by default
    assert.equal(found.tokenHash, undefined);

    assert.equal(
      record.toJSON().tokenHash,
      undefined
    );

    logger.info("Token hash protection passed");

    // Verify only the hash is stored
    const stored = await RefreshToken.findById(
      record._id
    ).select("+tokenHash");

    assert.equal(stored.tokenHash, tokenHash);

    assert.notEqual(stored.tokenHash, rawToken);

    logger.info("Secure token storage test passed");

    // Revoke token
    const revoked = await revokeRefreshToken(
      record._id,
      "logout"
    );

    assert.ok(revoked.revokedAt);

    assert.equal(
      revoked.revocationReason,
      "logout"
    );

    logger.info("Token revocation test passed");

    // Verify duplicate revocation is rejected
    const duplicateRevocation =
      await revokeRefreshToken(
        record._id,
        "logout"
      );

    assert.equal(duplicateRevocation, null);

    logger.info("Duplicate revocation test passed");

    logger.info("All token smoke tests passed");
  } catch (error) {
    logger.error(
      { err: error },
      "Refresh token test failed"
    );

    process.exitCode = 1;
  } finally {
    try {
      if (userId) {
        await RefreshToken.deleteMany({ userId });

        await User.deleteOne({ _id: userId });
      }
    } finally {
      await disconnectDB();
    }
  }
};

await testRefreshToken();