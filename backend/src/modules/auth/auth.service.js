import {
  USER_ROLES,
} from "../../constants/roles.js";

import {
  USER_STATUS,
} from "../../constants/user.constants.js";

import {
  AUTH_ERROR_CODES,
} from "../../constants/auth.constants.js";

import {
  AppError,
} from "../../utils/app-error.js";

import {
  hashPassword,
} from "../../utils/password.utils.js";

import {
  createUser,
  findUserByEmail,
} from "../user/user.repository.js";

import {
  registerSchema,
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