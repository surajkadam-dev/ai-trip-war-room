import { z } from "zod";

import {
  INTERACTION_TYPES,
  INTERACTION_SOURCES,
  RECOMMENDATION_LIMITS,
} from "../../constants/interaction.constants.js";

const objectIdSchema = z
  .string()
  .regex(
    /^[a-fA-F0-9]{24}$/,
    "Invalid ObjectId"
  )
  .transform((value) => value.toLowerCase());

export const clientInteractionSchema = z
  .object({
    venueId: objectIdSchema,

    interactionType: z.enum([
      INTERACTION_TYPES.VIEW,
      INTERACTION_TYPES.LIKE,
      INTERACTION_TYPES.DISLIKE,
    ]),

    eventId: z
      .string()
      .uuid()
      .transform((value) => value.toLowerCase()),

    source: z.enum([
      INTERACTION_SOURCES.CATALOG,
      INTERACTION_SOURCES.RECOMMENDATION,
      INTERACTION_SOURCES.AI_CONCIERGE,
    ]).default(INTERACTION_SOURCES.CATALOG),
  })
  .strict();

export const internalInteractionSchema = z
  .object({
    venueId: objectIdSchema,

    interactionType: z.enum([
      INTERACTION_TYPES.PIN,
      INTERACTION_TYPES.VOTE,
      INTERACTION_TYPES.COMPLETE,
    ]),

    eventId: z.string().trim().min(1).max(128),
  })
  .strict();

export const recommendationQuerySchema = z
  .object({
    destination: z
      .string()
      .trim()
      .toLowerCase()
      .min(1)
      .max(100)
      .optional(),

    limit: z.coerce
      .number()
      .int()
      .min(1)
      .max(RECOMMENDATION_LIMITS.MAX_LIMIT)
      .default(RECOMMENDATION_LIMITS.DEFAULT_LIMIT),
  })
  .strict();