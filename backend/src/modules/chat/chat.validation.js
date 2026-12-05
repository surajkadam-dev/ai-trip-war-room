import { z } from "zod";

import {
  CHAT_LIMITS,
  REACTION_TYPES,
} from "../../constants/chat.constants.js";

const objectIdSchema = z
  .string()
  .regex(/^[a-fA-F0-9]{24}$/, "Invalid ObjectId")
  .transform((value) => value.toLowerCase());

export const sendMessageSchema = z
  .object({
    body: z
      .string()
      .trim()
      .min(1, "Message cannot be empty")
      .max(CHAT_LIMITS.MAX_MESSAGE_LENGTH),

    clientMessageId: z
      .string()
      .uuid()
      .transform((value) => value.toLowerCase()),

    replyToMessageId: objectIdSchema
      .nullable()
      .optional()
      .default(null),
  })
  .strict();

export const messageHistorySchema = z
  .object({
    limit: z.coerce
      .number()
      .int()
      .min(1)
      .max(CHAT_LIMITS.MAX_PAGE_SIZE)
      .default(CHAT_LIMITS.DEFAULT_PAGE_SIZE),

    cursor: z
      .string()
      .min(1)
      .max(512)
      .optional(),
  })
  .strict();

export const setReactionSchema = z
  .object({
    emoji: z.enum(
      Object.values(REACTION_TYPES)
    ),
  })
  .strict();