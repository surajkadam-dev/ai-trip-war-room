import mongoose from "mongoose";

import {
  VENUE_CATEGORIES,
  VENUE_STATUS,
  PRICE_UNITS,
} from "../../constants/venue.constants.js";

import {
  DIETARY_TAGS,
  ACTIVITY_CATEGORIES,
  CURRENCIES,
} from "../../constants/travel.constants.js";

import {
  isValidCoordinates,
} from "../../utils/geo.utils.js";

const { Schema, model } = mongoose;

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

// GeoJSON location schema
const locationSchema = new Schema(
  {
    type: {
      type: String,
      enum: ["Point"],
      default: "Point",
      required: true,
    },

    coordinates: {
      type: [Number],
      required: true,
      validate: {
        validator: isValidCoordinates,
        message: "Invalid geographic coordinates",
      },
    },
  },
  {
    _id: false,
  }
);

// Opening hours schema
const openingHoursSchema = new Schema(
  {
    open: {
      type: String,
      required: true,
      match: TIME_PATTERN,
    },

    close: {
      type: String,
      required: true,
      match: TIME_PATTERN,
    },

    is24Hours: {
      type: Boolean,
      default: false,
    },
  },
  {
    _id: false,
  }
);

// Main venue schema
const venueSchema = new Schema(
  {
    venueId: {
      type: String,
      required: true,
      unique: true,
      immutable: true,
      trim: true,
      lowercase: true,
      maxlength: 100,
      match: /^[a-z0-9_-]+$/,
    },

    destination: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      maxlength: 100,
    },

    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 150,
    },

    category: {
      type: String,
      required: true,
      enum: Object.values(VENUE_CATEGORIES),
    },

    activityCategories: {
      type: [
        {
          type: String,
          enum: Object.values(ACTIVITY_CATEGORIES),
        },
      ],
      default: [],
    },

    description: {
      type: String,
      required: true,
      trim: true,
      minlength: 10,
      maxlength: 2000,
    },

    pricePerPersonMinor: {
      type: Number,
      required: true,
      min: 1,
      validate: {
        validator: Number.isSafeInteger,
        message: "Price must be a positive safe integer",
      },
    },

    priceUnit: {
      type: String,
      enum: Object.values(PRICE_UNITS),
      default: PRICE_UNITS.PER_PERSON,
    },

    currency: {
      type: String,
      enum: Object.values(CURRENCIES),
      default: CURRENCIES.INR,
    },

    dietaryTags: {
      type: [
        {
          type: String,
          enum: Object.values(DIETARY_TAGS),
        },
      ],
      default: [],
    },

    hours: {
      type: openingHoursSchema,
      required: true,
      validate: {
        validator: (hours) =>
          hours.is24Hours
            ? hours.open === "00:00" &&
              hours.close === "00:00"
            : hours.open !== hours.close,

        message: "Invalid opening hours",
      },
    },

    timezone: {
      type: String,
      default: "Asia/Kolkata",
      validate: {
        validator: (value) => {
          try {
            new Intl.DateTimeFormat("en", {
              timeZone: value,
            });

            return true;
          } catch {
            return false;
          }
        },

        message: "Invalid timezone",
      },
    },

    location: {
      type: locationSchema,
      required: true,
    },

    rating: {
      type: Number,
      required: true,
      min: 0,
      max: 5,
    },

    popularity: {
      type: Number,
      default: 0,
      min: 0,
      max: 100,
    },

    imageUrl: {
      type: String,
      default: null,
      maxlength: 2048,
    },

    status: {
      type: String,
      enum: Object.values(VENUE_STATUS),
      default: VENUE_STATUS.ACTIVE,
    },

    isMockData: {
      type: Boolean,
      default: true,
    },
  },
  {
    timestamps: true,
    collection: "venue_metadata",

    toJSON: {
      transform: (_doc, ret) => {
        delete ret.__v;

        return ret;
      },
    },
  }
);

// Destination-specific geospatial searches
venueSchema.index({
  destination: 1,
  location: "2dsphere",
});

// Category and status filtering
venueSchema.index({
  destination: 1,
  category: 1,
  status: 1,
});

// Budget-based filtering
venueSchema.index({
  destination: 1,
  category: 1,
  pricePerPersonMinor: 1,
});

export const Venue = model(
  "VenueMetadata",
  venueSchema
);