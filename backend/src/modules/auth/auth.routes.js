import { Router } from "express";

import { rateLimit } from "express-rate-limit";

// Controllers
import {
  register,
  login,
  refresh,
  logout,
  logoutAll,
  listSessions,
  revokeSession,
} from "./auth.controller.js";

// Validation
import {
  registerSchema,
  loginSchema,
  refreshBodySchema,
  logoutBodySchema,
  sessionParamsSchema,
} from "./auth.validation.js";

// Middlewares
import {
  validate,
} from "../../middlewares/validate.middleware.js";

import {
  requireTrustedOrigin,
} from "../../middlewares/origin.middleware.js";

import {
  requireAuth,
} from "../../middlewares/auth.middleware.js";

// Constants
import {
  AUTH_LIMITS,
} from "../../constants/auth.constants.js";

const router = Router();

const createAuthLimiter = ({
  windowMs,
  limit,
  message,
  skipSuccessfulRequests = false,
}) => {
  return rateLimit({
    windowMs,
    limit,

    standardHeaders: true,
    legacyHeaders: false,

    skipSuccessfulRequests,

    message: {
      success: false,
      message,
      code: "RATE_LIMIT_EXCEEDED",
    },
  });
};

const registerLimiter =
  createAuthLimiter({
    windowMs:
      AUTH_LIMITS.REGISTER_WINDOW_MS,

    limit:
      AUTH_LIMITS.REGISTER_RATE_LIMIT,

    message:
      "Too many registration attempts. Try again later.",
  });

const loginLimiter =
  createAuthLimiter({
    windowMs:
      AUTH_LIMITS.LOGIN_WINDOW_MS,

    limit:
      AUTH_LIMITS.LOGIN_RATE_LIMIT,

    skipSuccessfulRequests: true,

    message:
      "Too many login attempts. Try again later.",
  });

const refreshLimiter =
  createAuthLimiter({
    windowMs:
      AUTH_LIMITS.REFRESH_WINDOW_MS,

    limit:
      AUTH_LIMITS.REFRESH_RATE_LIMIT,

    message:
      "Too many refresh requests. Try again later.",
  });

const sessionLimiter =
  createAuthLimiter({
    windowMs:
      AUTH_LIMITS.SESSION_WINDOW_MS,

    limit:
      AUTH_LIMITS.SESSION_RATE_LIMIT,

    message:
      "Too many session requests. Try again later.",
  });

const normalizeEmptyBody = (
  req,
  res,
  next
) => {
  req.body ??= {};
  next();
};

// Public authentication routes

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

  normalizeEmptyBody,

  validate(refreshBodySchema),

  refresh
);

// Cookie-authenticated logout

router.post(
  "/logout",

  sessionLimiter,

  requireTrustedOrigin,

  normalizeEmptyBody,

  validate(logoutBodySchema),

  logout
);

// Protected session-management routes

router.post(
  "/logout-all",

  sessionLimiter,

  requireTrustedOrigin,

  requireAuth,

  normalizeEmptyBody,

  validate(logoutBodySchema),

  logoutAll
);

router.get(
  "/sessions",

  sessionLimiter,

  requireAuth,

  listSessions
);

router.delete(
  "/sessions/:sessionId",

  sessionLimiter,

  requireTrustedOrigin,

  requireAuth,

  validate(
    sessionParamsSchema,
    "params"
  ),

  revokeSession
);

export default router;