import mongoose from "mongoose";

import {
  ITINERARY_STAGE,
  ITINERARY_LIMITS,
} from "../../constants/itinerary.constants.js";

import {
  VENUE_CATEGORIES,
  PRICE_UNITS,
} from "../../constants/venue.constants.js";

import {
  CURRENCIES,
} from "../../constants/travel.constants.js";

const { Schema, model } = mongoose;

// Venue information captured when an item is pinned
const venueSnapshotSchema = new Schema(
  {
    datasetVenueId: {
      type: String,
      required: true,
      maxlength: 100,
    },

    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 150,
    },

    category: {
      type: String,
      required: true,
      enum: Object.values(VENUE_CATEGORIES),
    },

    pricePerPersonMinor: {
      type: Number,
      required: true,
      min: 1,
      validate: Number.isSafeInteger,
    },

    priceUnit: {
      type: String,
      required: true,
      enum: Object.values(PRICE_UNITS),
    },

    currency: {
      type: String,
      required: true,
      enum: Object.values(CURRENCIES),
    },
  },
  {
    _id: false,
  }
);

// Main itinerary item schema
const itineraryItemSchema = new Schema(
  {
    tripId: {
      type: Schema.Types.ObjectId,
      ref: "Trip",
      required: true,
      immutable: true,
    },

    venueId: {
      type: Schema.Types.ObjectId,
      ref: "VenueMetadata",
      required: true,
    },

    venueSnapshot: {
      type: venueSnapshotSchema,
      required: true,
    },

    dayIndex: {
      type: Number,
      required: true,
      min: 0,
      max: ITINERARY_LIMITS.MAX_DAY_INDEX,
      validate: Number.isInteger,
    },

    startTime: {
      type: Date,
      required: true,
    },

endTime: {
  type: Date,
  required: true,

  validate: {
    validator: function (value) {
      const startTime =
        this instanceof mongoose.Query
          ? this.get("startTime")
          : this.startTime;

      if (startTime == null) {
        return this instanceof mongoose.Query;
      }

      return (
        new Date(value).getTime() >
        new Date(startTime).getTime()
      );
    },

    message: "End time must be after start time",
  },
},

    lifecycleStage: {
      type: String,
      enum: Object.values(ITINERARY_STAGE),
      default: ITINERARY_STAGE.DRAFTING,
    },

    positionVersion: {
      type: Number,
      default: ITINERARY_LIMITS.INITIAL_VERSION,
      min: 0,
      required: true,
      validate: Number.isSafeInteger,
    },

    pinnedByUserId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      immutable: true,
    },

    lastModifiedByUserId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    attendeeIds: {
      type: [
        {
          type: Schema.Types.ObjectId,
          ref: "User",
        },
      ],
      default: [],

      validate: {
        validator: (ids) =>
          new Set(ids.map(String)).size === ids.length,

        message: "Duplicate attendees are not allowed",
      },
    },

    notes: {
      type: String,
      trim: true,
      maxlength: ITINERARY_LIMITS.MAX_NOTES_LENGTH,
      default: "",
    },

    lockedAt: {
      type: Date,
      default: null,
    },

    lockedByUserId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },

    isDeleted: {
      type: Boolean,
      default: false,
    },

    deletedAt: {
      type: Date,
      default: null,
    },

    deletedByUserId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
  },
  {
    timestamps: true,
    collection: "itinerary_items",

    toJSON: {
      transform: (_doc, ret) => {
        delete ret.__v;

        return ret;
      },
    },
  }
);

// Retrieve the entire trip board in schedule order
itineraryItemSchema.index({
  tripId: 1,
  isDeleted: 1,
  dayIndex: 1,
  startTime: 1,
});

// Retrieve items in a particular lifecycle stage
itineraryItemSchema.index({
  tripId: 1,
  isDeleted: 1,
  lifecycleStage: 1,
});

// Venue usage and recommendation queries
itineraryItemSchema.index({
  venueId: 1,
  createdAt: -1,
});

export const ItineraryItem = model(
  "ItineraryItem",
  itineraryItemSchema
);