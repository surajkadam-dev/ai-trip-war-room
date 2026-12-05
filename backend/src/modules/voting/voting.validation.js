import { z } from "zod";

import {
  VOTE_LIMITS,
} from "../../constants/voting.constants.js";

import {
  objectIdSchema,
  positionVersionSchema,
} from "../itinerary/itinerary.validation.js";

export const openContestedVoteSchema = z
  .object({
    itineraryItemId: objectIdSchema,

    title: z
      .string()
      .trim()
      .min(3)
      .max(150),

    candidateVenueIds: z
      .array(objectIdSchema)
      .min(VOTE_LIMITS.MIN_OPTIONS)
      .max(VOTE_LIMITS.MAX_OPTIONS)
      .refine(
        (ids) =>
          new Set(
            ids.map((id) => id.toLowerCase())
          ).size === ids.length,

        "Duplicate candidate venues are not allowed"
      ),

    durationSeconds: z
      .number()
      .int()
      .min(VOTE_LIMITS.MIN_DURATION_SECONDS)
      .max(VOTE_LIMITS.MAX_DURATION_SECONDS)
      .default(
        VOTE_LIMITS.DEFAULT_DURATION_SECONDS
      ),

    expectedVersion: positionVersionSchema,
  })
  .strict();

export const castVoteSchema = z
  .object({
    optionId: objectIdSchema,
  })
  .strict();