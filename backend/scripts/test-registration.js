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
  comparePassword,
} from "../src/utils/password.utils.js";

const testRegistration = async () => {
  const testId = randomUUID();

  const email =
    `registration-${testId}@example.com`;

  const concurrentEmail =
    `concurrent-${testId}@example.com`;

  const password = "StrongPassword@123";

  const endpoint =
    "/api/v1/auth/register";

  let connected = false;

  try {
    if (env.NODE_ENV !== "development") {
      throw new Error(
        "Registration test is for development only"
      );
    }

    await connectDB();

    connected = true;

    await User.init();

    // 1. Successful registration
    const response = await request(app)
      .post(endpoint)
      .send({
        name: "Registration Test User",
        email: email.toUpperCase(),
        password,
      });

    assert.equal(response.status, 201);

    assert.equal(
      response.body.success,
      true
    );

    const user = response.body.data.user;

    assert.equal(user.email, email);
    assert.equal(user.role, "user");
    assert.equal(user.status, "active");

    assert.equal(user.password, undefined);

    assert.equal(
      user.passwordHash,
      undefined
    );

    logger.info(
      "Successful registration test passed"
    );

    // 2. Verify password hashing
    const storedUser = await User.findOne({
      email,
    }).select("+passwordHash");

    assert.ok(storedUser);

    assert.notEqual(
      storedUser.passwordHash,
      password
    );

    assert.equal(
      await comparePassword(
        password,
        storedUser.passwordHash
      ),
      true
    );

    logger.info(
      "Password hashing test passed"
    );

    // 3. Duplicate email
    const duplicate = await request(app)
      .post(endpoint)
      .send({
        name: "Duplicate User",
        email,
        password,
      });

    assert.equal(duplicate.status, 409);

    assert.equal(
      duplicate.body.code,
      "EMAIL_ALREADY_EXISTS"
    );

    logger.info(
      "Duplicate email test passed"
    );

    // 4. Invalid email
    const invalidEmail = await request(app)
      .post(endpoint)
      .send({
        name: "Invalid Email User",
        email: "invalid-email",
        password,
      });

    assert.equal(
      invalidEmail.status,
      400
    );

    logger.info(
      "Invalid email validation test passed"
    );

    // 5. Short password
    const shortPassword = await request(app)
      .post(endpoint)
      .send({
        name: "Short Password User",
        email,
        password: "12345",
      });

    assert.equal(
      shortPassword.status,
      400
    );

    logger.info(
      "Short password validation test passed"
    );

    // 6. Privilege escalation
    const adminAttempt = await request(app)
      .post(endpoint)
      .send({
        name: "Unauthorized Admin",
        email,
        password,
        role: "admin",
      });

    assert.equal(
      adminAttempt.status,
      400
    );

    logger.info(
      "Privilege escalation test passed"
    );

    // 7. Missing password
    const missingPassword = await request(app)
      .post(endpoint)
      .send({
        name: "Missing Password User",
        email,
      });

    assert.equal(
      missingPassword.status,
      400
    );

    logger.info(
      "Required field validation test passed"
    );

    // 8. Password byte-length validation
    const longPassword = await request(app)
      .post(endpoint)
      .send({
        name: "Long Password User",
        email,
        password: "😀".repeat(20),
      });

    assert.equal(
      longPassword.status,
      400
    );

    logger.info(
      "Password byte-length test passed"
    );

    // 9. Concurrent duplicate registration
    const concurrentResults =
      await Promise.all(
        Array.from(
          { length: 2 },

          () =>
            request(app)
              .post(endpoint)
              .send({
                name: "Concurrent Test User",
                email: concurrentEmail,
                password,
              })
        )
      );

    const statuses = concurrentResults
      .map((result) => result.status)
      .sort((a, b) => a - b);

    assert.deepEqual(
      statuses,
      [201, 409]
    );

    assert.equal(
      await User.countDocuments({
        email: concurrentEmail,
      }),
      1
    );

    logger.info(
      "Concurrent registration test passed"
    );

    // 10. Registration rate limiting
    // Previous tests sent 9 HTTP requests.
    // The next request is allowed.
    const tenthRequest = await request(app)
      .post(endpoint)
      .send({
        name: "Rate Limit Test",
        email,
        password,
      });

    assert.equal(
      tenthRequest.status,
      409
    );

    // Request 11 must be blocked.
    const limited = await request(app)
      .post(endpoint)
      .send({
        name: "Rate Limit Test",
        email,
        password,
      });

    assert.equal(limited.status, 429);

    logger.info(
      "Registration rate limiting test passed"
    );

    logger.info(
      "All registration integration tests passed"
    );
  } catch (error) {
    logger.error(
      { err: error },
      "Registration integration test failed"
    );

    process.exitCode = 1;
  } finally {
    if (connected) {
      try {
        await User.deleteMany({
          email: {
            $in: [
              email,
              concurrentEmail,
            ],
          },
        });
      } finally {
        await disconnectDB();
      }
    }
  }
};

await testRegistration();