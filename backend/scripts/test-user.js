import bcrypt from "bcryptjs";
import { randomUUID } from "node:crypto";

import {
  connectDB,
  disconnectDB,
} from "../src/config/database.js";

import { env } from "../src/config/env.js";
import logger from "../src/config/logger.js";
import { User } from "../src/modules/user/user.model.js";

const testUserModel = async () => {
  let createdUserId;

  try {
    if (env.NODE_ENV !== "development") {
      throw new Error(
        "This script is for development only"
      );
    }

    await connectDB();

    // Wait for database indexes
    await User.init();

    const passwordHash = await bcrypt.hash(
      "TestPassword@123",
      12
    );

    const user = await User.create({
      name: "Test User",
      email: `test-${randomUUID()}@example.com`,
      passwordHash,

      preferences: {
        dietaryTags: ["vegetarian"],
        activityCategories: ["adventure", "nature"],
        budgetCeilingMinor: 500000,
        currency: "INR",
      },
    });

    createdUserId = user._id;

    const savedUser = await User.findById(
      createdUserId
    );

    logger.info(
      { user: savedUser.toJSON() },
      "User created successfully"
    );

    if (savedUser.passwordHash !== undefined) {
      throw new Error("Password hash was exposed");
    }

    logger.info("Password protection test passed");
  } catch (error) {
    logger.error(
      { err: error },
      "User model test failed"
    );

    process.exitCode = 1;
  } finally {
    try {
      if (createdUserId) {
        await User.deleteOne({
          _id: createdUserId,
        });
      }
    } finally {
      await disconnectDB();
    }
  }
};

await testUserModel();