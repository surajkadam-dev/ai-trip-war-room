import { Router } from "express";

import { rateLimit } from "express-rate-limit";

import {
  register,
  login,
} from "./auth.controller.js";

import {
  registerSchema,
  loginSchema,
} from "./auth.validation.js";

import {
  validate,
} from "../../middlewares/validate.middleware.js";

import {
  AUTH_LIMITS,
} from "../../constants/auth.constants.js";

const router = Router();

const registerLimiter = rateLimit({
  windowMs: AUTH_LIMITS.REGISTER_WINDOW_MS,

  limit: AUTH_LIMITS.REGISTER_RATE_LIMIT,

  standardHeaders: true,
  legacyHeaders: false,

  message: {
    success: false,

    message:
      "Too many registration attempts. Try again later.",

    code: "RATE_LIMIT_EXCEEDED",
  },
});

const loginLimiter = rateLimit({
  windowMs: AUTH_LIMITS.LOGIN_WINDOW_MS,

  limit: AUTH_LIMITS.LOGIN_RATE_LIMIT,

  standardHeaders: true,
  legacyHeaders: false,

  skipSuccessfulRequests: true,

  message: {
    success: false,

    message:
      "Too many login attempts. Try again later.",

    code: "RATE_LIMIT_EXCEEDED",
  },
});

router.post(
  "/register",

  registerLimiter,

  validate(registerSchema),

  register
);

router.post(
  "/login",

  loginLimiter,

  validate(loginSchema),

  login
);

export default router;