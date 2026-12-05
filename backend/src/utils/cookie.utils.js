import { env } from "../config/env.js";

import {
  AUTH_COOKIES,
} from "../constants/auth.constants.js";

const getRefreshCookieOptions = () => ({
  httpOnly: true,

  secure: env.NODE_ENV === "production",

  sameSite: "strict",

  path: AUTH_COOKIES.PATH,
});

export const setRefreshTokenCookie = (
  res,
  refreshToken,
  expiresAt
) => {
  const maxAge = Math.max(
    0,
    expiresAt.getTime() - Date.now()
  );

  res.cookie(
    AUTH_COOKIES.REFRESH_TOKEN,
    refreshToken,

    {
      ...getRefreshCookieOptions(),
      maxAge,
    }
  );
};

export const clearRefreshTokenCookie = (
  res
) => {
  res.clearCookie(
    AUTH_COOKIES.REFRESH_TOKEN,

    getRefreshCookieOptions()
  );
};