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
} from "../../constants/auth.constants.js";

// Configuration
import { env } from "../../config/env.js";

// Utilities
import { AppError } from "../../utils/app-error.js";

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

// Repositories
import {
  createUser,
  findUserByEmail,
  findUserByEmailWithPassword,
  updateLastLogin,
} from "../user/user.repository.js";

import {
  createRefreshTokenRecord,
} from "./refresh-token.repository.js";

// Validation
import {
  registerSchema,
  loginSchema,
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
        // Confirm that the account and password
        // have not changed during login.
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
