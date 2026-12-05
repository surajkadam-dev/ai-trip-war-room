import { z } from "zod";

import {
  AUTH_LIMITS,
} from "../../constants/auth.constants.js";

export const registerSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, "Name must contain at least 2 characters")
      .max(100, "Name is too long"),

    email: z
      .string()
      .trim()
      .toLowerCase()
      .email("Invalid email address")
      .max(254),

    password: z
      .string()
      .min(
        AUTH_LIMITS.PASSWORD_MIN_LENGTH,
        "Password must contain at least 12 characters"
      )
      .refine(
        (value) =>
          Buffer.byteLength(value, "utf8") <=
          AUTH_LIMITS.PASSWORD_MAX_BYTES,
        {
          message: "Password cannot exceed 72 bytes",
        }
      ),
  })
  .strict();
export const loginSchema = z
  .object({
    email: z
      .string()
      .trim()
      .toLowerCase()
      .email("Invalid email address")
      .max(254),

    password: z
      .string()
      .min(1, "Password is required")
      .refine(
        (value) =>
          Buffer.byteLength(value, "utf8") <=
          AUTH_LIMITS.PASSWORD_MAX_BYTES,

        {
          message: "Password cannot exceed 72 bytes",
        }
      ),
  })
  .strict();
  export const refreshTokenSchema = z
  .string()
  .length(AUTH_LIMITS.REFRESH_TOKEN_LENGTH)
  .regex(
    /^[a-f0-9]{128}$/,
    "Invalid refresh token format"
  );

export const refreshBodySchema = z
  .object({})
  .strict();

  export const logoutBodySchema = z
  .object({})
  .strict();

export const sessionParamsSchema = z
  .object({
    sessionId: z
      .string()
      .regex(
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
        "Invalid session ID"
      )
      .transform((value) =>
        value.toLowerCase()
      ),
  })
  .strict();

