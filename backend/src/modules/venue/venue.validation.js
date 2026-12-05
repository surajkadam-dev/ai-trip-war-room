import { z } from "zod";

import {
  VENUE_CATEGORIES,
  PRICE_UNITS,
  VENUE_STATUS,
} from "../../constants/venue.constants.js";

import {
  DIETARY_TAGS,
  ACTIVITY_CATEGORIES,
  CURRENCIES,
} from "../../constants/travel.constants.js";

const timeSchema = z.string().regex(
  /^([01]\d|2[0-3]):[0-5]\d$/,
  "Time must use HH:mm format"
);

const hoursSchema = z
  .object({
    open: timeSchema,
    close: timeSchema,
    is24Hours: z.boolean().default(false),
  })
  .strict()
  .refine(
    (hours) =>
      hours.is24Hours
        ? hours.open === "00:00" &&
          hours.close === "00:00"
        : hours.open !== hours.close,
    {
      message: "Invalid operating hours",
      path: ["close"],
    }
  );

const locationSchema = z
  .object({
    type: z.literal("Point"),

    coordinates: z.tuple([
      z.number().min(-180).max(180),
      z.number().min(-90).max(90),
    ]),
  })
  .strict();

export const venueInputSchema = z
  .object({
    venueId: z
      .string()
      .trim()
      .toLowerCase()
      .min(1)
      .max(100)
      .regex(/^[a-z0-9_-]+$/),

    destination: z
      .string()
      .trim()
      .toLowerCase()
      .min(1)
      .max(100),

    name: z.string().trim().min(2).max(150),

    category: z.enum(
      Object.values(VENUE_CATEGORIES)
    ),

    activityCategories: z
      .array(
        z.enum(Object.values(ACTIVITY_CATEGORIES))
      )
      .default([]),

    description: z
      .string()
      .trim()
      .min(10)
      .max(2000),

    pricePerPersonMinor: z
      .number()
      .int()
      .positive()
      .max(Number.MAX_SAFE_INTEGER),

    priceUnit: z
      .enum(Object.values(PRICE_UNITS))
      .default(PRICE_UNITS.PER_PERSON),

    currency: z
      .enum(Object.values(CURRENCIES))
      .default(CURRENCIES.INR),

    dietaryTags: z
      .array(z.enum(Object.values(DIETARY_TAGS)))
      .default([]),

    hours: hoursSchema,

    timezone: z
      .string()
      .refine((value) => {
        try {
          new Intl.DateTimeFormat("en", {
            timeZone: value,
          });

          return true;
        } catch {
          return false;
        }
      }, "Invalid timezone")
      .default("Asia/Kolkata"),

    location: locationSchema,

    rating: z.number().min(0).max(5),

    popularity: z.number().min(0).max(100).default(0),

    imageUrl: z
      .string()
      .url()
      .max(2048)
      .nullable()
      .default(null),

    status: z
      .enum(Object.values(VENUE_STATUS))
      .default(VENUE_STATUS.ACTIVE),

    isMockData: z.boolean().default(true),
  })
  .strict();

export const venueDatasetSchema = z
  .array(venueInputSchema)
  .min(1)
  .max(1000)
  .superRefine((venues, ctx) => {
    const seen = new Set();

    venues.forEach((venue, index) => {
      if (seen.has(venue.venueId)) {
        ctx.addIssue({
          code: "custom",
          path: [index, "venueId"],
          message: "Duplicate venueId in dataset",
        });
      }

      seen.add(venue.venueId);
    });
  });