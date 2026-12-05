import mongoose from "mongoose";

import { AppError } from "./app-error.js";

import {
  CHAT_ERROR_CODES,
} from "../constants/chat.constants.js";

export const encodeMessageCursor = (message) => {
  const payload = {
    v: 1,
    tripId: String(message.tripId),
    createdAt: message.createdAt.toISOString(),
    id: String(message._id),
  };

  return Buffer.from(
    JSON.stringify(payload),
    "utf8"
  ).toString("base64url");
};

export const decodeMessageCursor = (
  cursor,
  expectedTripId
) => {
  try {
    if (
      typeof cursor !== "string" ||
      cursor.length > 512 ||
      !/^[A-Za-z0-9_-]+$/.test(cursor)
    ) {
      throw new Error("Invalid cursor format");
    }

    const decoded = JSON.parse(
      Buffer.from(cursor, "base64url")
        .toString("utf8")
    );

    if (
      decoded.v !== 1 ||
      decoded.tripId !== String(expectedTripId) ||
      typeof decoded.id !== "string" ||
      !/^[a-fA-F0-9]{24}$/.test(decoded.id) ||
      typeof decoded.createdAt !== "string"
    ) {
      throw new Error("Invalid cursor payload");
    }

    const createdAt = new Date(
      decoded.createdAt
    );

    if (
      !Number.isFinite(createdAt.getTime())
    ) {
      throw new Error("Invalid cursor timestamp");
    }

    return {
      createdAt,
      id: new mongoose.Types.ObjectId(
        decoded.id
      ),
    };
  } catch {
    throw new AppError(
      "Invalid message history cursor",
      400,
      CHAT_ERROR_CODES.INVALID_CURSOR
    );
  }
};