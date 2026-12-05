import mongoose from "mongoose";

import {
  VOTE_TYPES,
  VOTE_STATUS,
  VOTE_LIMITS,
} from "../../constants/voting.constants.js";

import {
  BUDGET_SPLIT_TYPES,
} from "../../constants/trip.constants.js";

import {
  VENUE_CATEGORIES,
  PRICE_UNITS,
} from "../../constants/venue.constants.js";

import {
  CURRENCIES,
} from "../../constants/travel.constants.js";

const { Schema, model } = mongoose;

// Preserve venue information at voting time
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

// Individual candidate option
const voteOptionSchema = new Schema(
  {
    label: {
      type: String,
      required: true,
      trim: true,
      maxlength: 150,
    },

    venueId: {
      type: Schema.Types.ObjectId,
      ref: "VenueMetadata",
      default: null,
    },

    venueSnapshot: {
      type: venueSnapshotSchema,
      default: null,
    },

    budgetSplitType: {
      type: String,
      enum: Object.values(BUDGET_SPLIT_TYPES),
      default: null,
    },
  }
);

// Final vote count per option
const voteResultSchema = new Schema(
  {
    optionId: {
      type: Schema.Types.ObjectId,
      required: true,
    },

    count: {
      type: Number,
      required: true,
      min: 0,
      validate: Number.isSafeInteger,
    },
  },
  {
    _id: false,
  }
);

// Main voting session schema
const voteSchema = new Schema(
  {
    tripId: {
      type: Schema.Types.ObjectId,
      ref: "Trip",
      required: true,
      immutable: true,
    },

    itineraryItemId: {
      type: Schema.Types.ObjectId,
      ref: "ItineraryItem",
      default: null,
      immutable: true,
    },

    type: {
      type: String,
      enum: Object.values(VOTE_TYPES),
      required: true,
      immutable: true,
    },

    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 150,
    },

    options: {
      type: [voteOptionSchema],
      required: true,
      immutable: true,

      validate: {
        validator: (options) =>
          options.length >= VOTE_LIMITS.MIN_OPTIONS &&
          options.length <= VOTE_LIMITS.MAX_OPTIONS,

        message: "Invalid number of voting options",
      },
    },

    eligibleVoterIds: {
      type: [
        {
          type: Schema.Types.ObjectId,
          ref: "User",
        },
      ],

      required: true,
      immutable: true,

      validate: {
        validator: (ids) =>
          ids.length >= 1 &&
          ids.length <= VOTE_LIMITS.MAX_VOTERS &&
          new Set(ids.map(String)).size === ids.length,

        message: "Invalid eligible voter list",
      },
    },

    openedByUserId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      immutable: true,
    },

    openedAt: {
      type: Date,
      required: true,
      immutable: true,
    },

    deadlineAt: {
      type: Date,
      required: true,
      immutable: true,
    },

    // Item version after entering voting stage
    itemVersionAtOpen: {
      type: Number,
      default: null,
      immutable: true,
      min: 0,
      validate: {
        validator: (value) =>
          value === null ||
          Number.isSafeInteger(value),
      },
    },

    status: {
      type: String,
      enum: Object.values(VOTE_STATUS),
      default: VOTE_STATUS.OPEN,
    },

    ballotCount: {
      type: Number,
      default: 0,
      min: 0,
      max: VOTE_LIMITS.MAX_VOTERS,
      validate: Number.isSafeInteger,
    },

    winningOptionId: {
      type: Schema.Types.ObjectId,
      default: null,
    },

    results: {
      type: [voteResultSchema],
      default: [],
    },

    resolvedAt: {
      type: Date,
      default: null,
    },

    cancellationReason: {
      type: String,
      enum: [
        "no_votes",
        "leader_cancelled",
        "item_changed",
        "constraints_changed",
      ],
      default: null,
    },
  },
  {
    timestamps: true,
    collection: "votes",

    toJSON: {
      transform: (_doc, ret) => {
        delete ret.__v;

        return ret;
      },
    },
  }
);

// Validate complete voting documents
voteSchema.pre("validate", function () {
  if (
    this.openedAt &&
    this.deadlineAt &&
    this.deadlineAt <= this.openedAt
  ) {
    this.invalidate(
      "deadlineAt",
      "Deadline must be after opening time"
    );
  }

  if (this.type === VOTE_TYPES.CONTESTED_SLOT) {
    if (!this.itineraryItemId) {
      this.invalidate(
        "itineraryItemId",
        "Contested-slot vote requires an itinerary item"
      );
    }

    if (!Number.isSafeInteger(this.itemVersionAtOpen)) {
      this.invalidate(
        "itemVersionAtOpen",
        "Item version is required"
      );
    }

    const venueIds = [];

    for (const option of this.options ?? []) {
      if (
        !option.venueId ||
        !option.venueSnapshot ||
        option.budgetSplitType !== null
      ) {
        this.invalidate(
          "options",
          "Invalid contested-slot option"
        );
      }

      venueIds.push(String(option.venueId));
    }

    if (new Set(venueIds).size !== venueIds.length) {
      this.invalidate(
        "options",
        "Duplicate candidate venues are not allowed"
      );
    }
  }

  if (this.type === VOTE_TYPES.BUDGET_SPLIT) {
    if (
      this.itineraryItemId !== null ||
      this.itemVersionAtOpen !== null
    ) {
      this.invalidate(
        "itineraryItemId",
        "Budget vote cannot reference an itinerary item"
      );
    }

    const splitTypes = [];

    for (const option of this.options ?? []) {
      if (
        !option.budgetSplitType ||
        option.venueId !== null ||
        option.venueSnapshot !== null
      ) {
        this.invalidate(
          "options",
          "Invalid budget split option"
        );
      }

      splitTypes.push(option.budgetSplitType);
    }

    if (new Set(splitTypes).size !== splitTypes.length) {
      this.invalidate(
        "options",
        "Duplicate budget split options"
      );
    }
  }
});

// Only one open vote per itinerary item
voteSchema.index(
  {
    itineraryItemId: 1,
  },
  {
    unique: true,

    partialFilterExpression: {
      type: VOTE_TYPES.CONTESTED_SLOT,
      status: VOTE_STATUS.OPEN,
    },
  }
);

// Only one open budget vote per trip
voteSchema.index(
  {
    tripId: 1,
    type: 1,
  },
  {
    unique: true,

    partialFilterExpression: {
      type: VOTE_TYPES.BUDGET_SPLIT,
      status: VOTE_STATUS.OPEN,
    },
  }
);

// Find voting sessions within a trip
voteSchema.index({
  tripId: 1,
  status: 1,
  createdAt: -1,
});

// Find expired voting sessions
voteSchema.index({
  status: 1,
  deadlineAt: 1,
});

export const Vote = model("Vote", voteSchema);