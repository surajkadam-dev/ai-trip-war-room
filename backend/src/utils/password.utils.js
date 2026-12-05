import bcrypt from "bcryptjs";
import { randomBytes } from "node:crypto";

import {
  AUTH_LIMITS,
} from "../constants/auth.constants.js";

export const hashPassword = async (password) => {
  if (
    typeof password !== "string" ||
    Buffer.byteLength(password, "utf8") >
      AUTH_LIMITS.PASSWORD_MAX_BYTES
  ) {
    throw new RangeError("Invalid password length");
  }

  return bcrypt.hash(
    password,
    AUTH_LIMITS.BCRYPT_SALT_ROUNDS
  );
};

export const comparePassword = async (
  password,
  passwordHash
) => {
  if (
    typeof password !== "string" ||
    Buffer.byteLength(password, "utf8") >
      AUTH_LIMITS.PASSWORD_MAX_BYTES
  ) {
    return false;
  }

  return bcrypt.compare(
    password,
    passwordHash
  );
};

let dummyPasswordHashPromise;

export const getDummyPasswordHash = async () => {
  if (!dummyPasswordHashPromise) {
    dummyPasswordHashPromise = bcrypt.hash(
      randomBytes(32).toString("hex"),

      AUTH_LIMITS.BCRYPT_SALT_ROUNDS
    );
  }

  return dummyPasswordHashPromise;
};