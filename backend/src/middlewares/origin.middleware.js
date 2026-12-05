import { env } from "../config/env.js";

import {
  AppError,
} from "../utils/app-error.js";

import {
  AUTH_ERROR_CODES,
} from "../constants/auth.constants.js";

const allowedOrigin = new URL(
  env.CLIENT_URL
).origin;

export const requireTrustedOrigin = (
  req,
  res,
  next
) => {
  const origin = req.get("origin");

  const fetchSite = req.get(
    "sec-fetch-site"
  );

  // Reject browser requests from unrelated sites.
  if (fetchSite === "cross-site") {
    return next(
      new AppError(
        "Untrusted request origin",
        403,
        AUTH_ERROR_CODES.INVALID_ORIGIN
      )
    );
  }

  // Allow Postman and server-side clients
  // that do not provide browser origin headers.
  if (!origin) {
    return next();
  }

  if (origin !== allowedOrigin) {
    return next(
      new AppError(
        "Untrusted request origin",
        403,
        AUTH_ERROR_CODES.INVALID_ORIGIN
      )
    );
  }

  next();
};