import { z } from "zod";

import {
  ITINERARY_LIMITS,
} from "../../constants/itinerary.constants.js";

export const objectIdSchema = z
  .string()
  .regex(
    /^[a-fA-F0-9]{24}$/,
    "Invalid MongoDB ObjectId"
  );

const dateTimeSchema = z
  .string()
  .datetime({ offset: true })
  .transform((value) => new Date(value));

const dayIndexSchema = z
  .number()
  .int()
  .min(0)
  .max(ITINERARY_LIMITS.MAX_DAY_INDEX);

export const positionVersionSchema = z
  .number()
  .int()
  .min(0)
  .max(Number.MAX_SAFE_INTEGER - 1);

// Pin a new venue
export const createItineraryItemSchema = z
  .object({
    venueId: objectIdSchema,

    dayIndex: dayIndexSchema,

    startTime: dateTimeSchema,

    endTime: dateTimeSchema,

    attendeeIds: z
      .array(objectIdSchema)
      .min(1)
      .max(50)
      .refine(
        (ids) =>
          new Set(ids.map(id => id.toLowerCase()))
            .size === ids.length,

        "Duplicate attendees are not allowed"
      ),

    notes: z
      .string()
      .trim()
      .max(ITINERARY_LIMITS.MAX_NOTES_LENGTH)
      .default(""),
  })
  .strict()
  .refine(
    (data) => data.endTime > data.startTime,
    {
      message: "End time must be after start time",
      path: ["endTime"],
    }
  );

// Move an existing item
export const moveItineraryItemSchema = z
  .object({
    dayIndex: dayIndexSchema,

    startTime: dateTimeSchema,

    endTime: dateTimeSchema,

    expectedVersion: positionVersionSchema,
  })
  .strict()
  .refine(
    (data) => data.endTime > data.startTime,
    {
      message: "End time must be after start time",
      path: ["endTime"],
    }
  );

// Lock, unlock or remove an item
export const itineraryVersionSchema = z
  .object({
    expectedVersion: positionVersionSchema,
  })
  .strict();