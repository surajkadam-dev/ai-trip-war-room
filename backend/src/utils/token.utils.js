import jwt from "jsonwebtoken";

import {
  randomBytes,
  randomUUID,
  createHash,
} from "node:crypto";

import { env } from "../config/env.js";

// Generate a unique login session ID
export const generateSessionId = () => {
  return randomUUID();
};

// Generate a cryptographically secure refresh token
export const generateRefreshToken = () => {
  return randomBytes(64).toString("hex");
};

// Hash refresh token before database storage
export const hashRefreshToken = (token) => {
  return createHash("sha256")
    .update(token)
    .digest("hex");
};

// Calculate refresh token expiration
export const getRefreshTokenExpiry = () => {
  const millisecondsPerDay = 24 * 60 * 60 * 1000;

  return new Date(
    Date.now() +
      env.REFRESH_TOKEN_EXPIRES_DAYS *
        millisecondsPerDay
  );
};

// Generate JWT access token
export const generateAccessToken = (
  user,
  sessionId
) => {
  return jwt.sign(
    {
      role: user.role,
      sid: sessionId,
      type: "access",
    },
    env.JWT_ACCESS_SECRET,
    {
      algorithm: "HS256",
      subject: user._id.toString(),
      expiresIn: env.JWT_ACCESS_EXPIRES_IN,
      issuer: env.JWT_ISSUER,
      audience: env.JWT_AUDIENCE,
      jwtid: randomUUID(),
    }
  );
};

// Verify JWT access token
export const verifyAccessToken = (token) => {
  const payload = jwt.verify(
    token,
    env.JWT_ACCESS_SECRET,
    {
      algorithms: ["HS256"],
      issuer: env.JWT_ISSUER,
      audience: env.JWT_AUDIENCE,
    }
  );

  if (
    typeof payload !== "object" ||
    payload.type !== "access" ||
    typeof payload.sub !== "string" ||
    typeof payload.sid !== "string"
  ) {
    throw new Error("Invalid access token payload");
  }

  return payload;
};