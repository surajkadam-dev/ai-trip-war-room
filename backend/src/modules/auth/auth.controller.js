import {
  registerUser,
  loginUser,
  refreshUserSession,
} from "./auth.service.js";

import {
  asyncHandler,
} from "../../utils/async-handler.js";

import {
  setRefreshTokenCookie,
  clearRefreshTokenCookie,
} from "../../utils/cookie.utils.js";

import {
  AUTH_COOKIES,
} from "../../constants/auth.constants.js";

import {
  AppError,
} from "../../utils/app-error.js";

export const register = asyncHandler(
  async (req, res) => {
    const user = await registerUser(
      req.validated.body
    );

    return res.status(201).json({
      success: true,

      message: "User registered successfully",

      data: {
        user,
      },
    });
  }
);

export const login = asyncHandler(
  async (req, res) => {
    const result = await loginUser(
      req.validated.body,

      {
        userAgent: req.get("user-agent"),
      }
    );

    setRefreshTokenCookie(
      res,
      result.refreshToken,
      result.refreshTokenExpiresAt
    );

    res.set("Cache-Control", "no-store");

    return res.status(200).json({
      success: true,

      message: "Login successful",

      data: {
        user: result.user,

        accessToken: result.accessToken,

        tokenType: "Bearer",

        expiresIn:
          result.accessTokenExpiresIn,

        sessionId: result.sessionId,
      },
    });
  }
);

export const refresh = asyncHandler(
  async (req, res) => {
    res.set("Cache-Control", "no-store");

    const rawRefreshToken =
      req.cookies?.[
        AUTH_COOKIES.REFRESH_TOKEN
      ];

    try {
      const result =
        await refreshUserSession(
          rawRefreshToken,

          {
            userAgent: req.get("user-agent"),
          }
        );

      setRefreshTokenCookie(
        res,
        result.refreshToken,
        result.refreshTokenExpiresAt
      );

      return res.status(200).json({
        success: true,

        message: "Token refreshed successfully",

        data: {
          user: result.user,

          accessToken: result.accessToken,

          tokenType: "Bearer",

          expiresIn:
            result.accessTokenExpiresIn,

          sessionId: result.sessionId,
        },
      });
    } catch (error) {
      // Clear invalid or revoked credentials.
      // Preserve cookies on unexpected server errors.
      if (
        error instanceof AppError &&
        [401, 403].includes(error.statusCode)
      ) {
        clearRefreshTokenCookie(res);
      }

      throw error;
    }
  }
);