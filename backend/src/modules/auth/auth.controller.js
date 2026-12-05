import {
  registerUser,
  loginUser
} from "./auth.service.js";

import {
  asyncHandler,
} from "../../utils/async-handler.js";
import {
  setRefreshTokenCookie,
} from "../../utils/cookie.utils.js";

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

    // Authentication responses must not be cached.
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