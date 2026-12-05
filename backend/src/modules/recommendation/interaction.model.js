import mongoose from "mongoose";

import {
  INTERACTION_TYPES,
  INTERACTION_SOURCES,
  RECOMMENDATION_LIMITS,
} from "../../constants/interaction.constants.js";

import {
  VENUE_CATEGORIES,
} from "../../constants/venue.constants.js";

import {
  ACTIVITY_CATEGORIES,
} from "../../constants/travel.constants.js";

const { Schema, model } = mongoose;

const interactionSchema = new Schema(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      immutable: true,
    },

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
      immutable: true,
    },

    destination: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      maxlength: 100,
      immutable: true,
    },

    category: {
      type: String,
      required: true,
      enum: Object.values(VENUE_CATEGORIES),
      immutable: true,
    },

    activityCategories: {
      type: [
        {
          type: String,
          enum: Object.values(
            ACTIVITY_CATEGORIES
          ),
        },
      ],
      default: [],
      immutable: true,
    },

    interactionType: {
      type: String,
      required: true,
      enum: Object.values(INTERACTION_TYPES),
      immutable: true,
    },

    // null means no explicit like/dislike feedback
    liked: {
      type: Boolean,
      default: null,
      immutable: true,
    },

    source: {
      type: String,
      required: true,
      enum: Object.values(INTERACTION_SOURCES),
      immutable: true,
    },

    coTraveledWith: {
      type: [
        {
          type: Schema.Types.ObjectId,
          ref: "User",
        },
      ],

      default: [],
      immutable: true,

      validate: {
        validator: (ids) =>
          ids.length <=
            RECOMMENDATION_LIMITS.MAX_CO_TRAVELERS &&
          new Set(ids.map(String)).size ===
            ids.length,

        message: "Invalid co-traveler list",
      },
    },

    // Unique identifier for retry protection
    eventId: {
      type: String,
      required: true,
      immutable: true,
      maxlength: 128,
      trim: true,
    },
  },
  {
    timestamps: true,
    collection: "interactions",

    toJSON: {
      transform: (_doc, ret) => {
        delete ret.__v;
        return ret;
      },
    },
  }
);

interactionSchema.pre("validate", function () {
  if (
    this.interactionType ===
    INTERACTION_TYPES.LIKE
  ) {
    this.liked = true;
  } else if (
    this.interactionType ===
    INTERACTION_TYPES.DISLIKE
  ) {
    this.liked = false;
  } else {
    this.liked = null;
  }

  const includesSelf =
    this.coTraveledWith.some(
      (id) =>
        String(id) === String(this.userId)
    );

  if (includesSelf) {
    this.invalidate(
      "coTraveledWith",
      "User cannot be their own co-traveler"
    );
  }
});

// Duplicate event protection
interactionSchema.index(
  {
    userId: 1,
    eventId: 1,
  },
  {
    unique: true,
  }
);

// User preference history
interactionSchema.index({
  userId: 1,
  createdAt: -1,
  _id: -1,
});

// Collaborative filtering queries
interactionSchema.index({
  venueId: 1,
  createdAt: -1,
});

// Destination-based interaction history
interactionSchema.index({
  destination: 1,
  category: 1,
  createdAt: -1,
});

// Trip interaction analytics
interactionSchema.index({
  tripId: 1,
  createdAt: -1,
});

export const Interaction = model(
  "Interaction",
  interactionSchema
);