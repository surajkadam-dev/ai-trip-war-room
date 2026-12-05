import {
  registerUser,
} from "./auth.service.js";

import {
  asyncHandler,
} from "../../utils/async-handler.js";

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