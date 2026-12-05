import { Router } from "express";

import { rateLimit } from "express-rate-limit";

import {
  register,
  login,
  refresh,
} from "./auth.controller.js";

import {
  registerSchema,
  loginSchema,
  refreshBodySchema,
} from "./auth.validation.js";

import {
  validate,
} from "../../middlewares/validate.middleware.js";

import {
  requireTrustedOrigin,
} from "../../middlewares/origin.middleware.js";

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

const refreshLimiter = rateLimit({
  windowMs: AUTH_LIMITS.REFRESH_WINDOW_MS,

  limit: AUTH_LIMITS.REFRESH_RATE_LIMIT,

  standardHeaders: true,
  legacyHeaders: false,

  message: {
    success: false,

    message:
      "Too many refresh requests. Try again later.",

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

  requireTrustedOrigin,

  validate(loginSchema),

  login
);

router.post(
  "/refresh",

  refreshLimiter,

  requireTrustedOrigin,

  // Express may leave req.body undefined
  // when no request body is supplied.
  (req, res, next) => {
    req.body ??= {};
    next();
  },

  validate(refreshBodySchema),

  refresh
);

export default router;