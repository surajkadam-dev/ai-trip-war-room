import { Venue } from "./venue.model.js";

import {
  VENUE_STATUS,
  VENUE_LIMITS,
  VENUE_CATEGORIES,
} from "../../constants/venue.constants.js";

import {
  DIETARY_TAGS,
} from "../../constants/travel.constants.js";

import {
  createGeoPoint,
  kilometersToMeters,
} from "../../utils/geo.utils.js";

// Find venue by stable dataset identifier
export const findVenueById = async (venueId) => {
  return Venue.findOne({
    venueId,
    status: VENUE_STATUS.ACTIVE,
  }).lean();
};

// Find all active venues in a destination
export const findVenuesByDestination = async (
  destination,
  limit = VENUE_LIMITS.DEFAULT_RESULT_LIMIT
) => {
  if (
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > VENUE_LIMITS.MAX_RESULT_LIMIT
  ) {
    throw new RangeError("Invalid result limit");
  }

  return Venue.find({
    destination: destination.trim().toLowerCase(),
    status: VENUE_STATUS.ACTIVE,
  })
    .sort({ rating: -1, venueId: 1 })
    .limit(limit)
    .lean();
};

// Find nearby venues with basic hard constraints
export const findNearbyVenues = async ({
  destination,
  latitude,
  longitude,
  radiusKm = VENUE_LIMITS.DEFAULT_RADIUS_KM,
  category,
  maxPriceMinor,
  dietaryTags = [],
  limit = VENUE_LIMITS.DEFAULT_RESULT_LIMIT,
}) => {
  if (
    !Number.isFinite(radiusKm) ||
    radiusKm <= 0 ||
    radiusKm > VENUE_LIMITS.MAX_RADIUS_KM
  ) {
    throw new RangeError("Invalid search radius");
  }

  if (
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > VENUE_LIMITS.MAX_RESULT_LIMIT
  ) {
    throw new RangeError("Invalid result limit");
  }

  const near = createGeoPoint(
    latitude,
    longitude
  );

  const query = {
    destination: destination.trim().toLowerCase(),
    status: VENUE_STATUS.ACTIVE,
  };

  if (category !== undefined) {
    if (
      !Object.values(VENUE_CATEGORIES).includes(category)
    ) {
      throw new RangeError("Invalid venue category");
    }

    query.category = category;
  }

  if (maxPriceMinor !== undefined) {
    if (
      !Number.isSafeInteger(maxPriceMinor) ||
      maxPriceMinor < 0
    ) {
      throw new RangeError("Invalid budget ceiling");
    }

    query.pricePerPersonMinor = {
      $lte: maxPriceMinor,
    };
  }

  if (
    !Array.isArray(dietaryTags) ||
    !dietaryTags.every((tag) =>
      Object.values(DIETARY_TAGS).includes(tag)
    )
  ) {
    throw new RangeError("Invalid dietary tags");
  }

  if (dietaryTags.length > 0) {
    query.dietaryTags = {
      $all: dietaryTags,
    };
  }

  return Venue.aggregate([
    {
      $geoNear: {
        near,
        key: "location",
        distanceField: "distanceMeters",
        maxDistance: kilometersToMeters(radiusKm),
        spherical: true,
        query,
      },
    },

    {
      $sort: {
        distanceMeters: 1,
        venueId: 1,
      },
    },

    {
      $limit: limit,
    },

    {
      $project: {
        __v: 0,
      },
    },
  ]);
};