import assert from "node:assert/strict";

import {
  connectDB,
  disconnectDB,
} from "../src/config/database.js";

import { env } from "../src/config/env.js";
import logger from "../src/config/logger.js";

import { Venue } from
  "../src/modules/venue/venue.model.js";

import {
  venueInputSchema,
  venueDatasetSchema,
} from "../src/modules/venue/venue.validation.js";

import {
  findVenueById,
  findNearbyVenues,
  findVenuesByDestination,
} from "../src/modules/venue/venue.repository.js";

const testVenueModule = async () => {
  try {
    if (env.NODE_ENV !== "development") {
      throw new Error(
        "This script is for development only"
      );
    }

    await connectDB();

    await Venue.init();

    // Test destination dataset
    const venues = await findVenuesByDestination(
      "goa"
    );

    assert.ok(venues.length >= 8);

    logger.info("Destination dataset test passed");

    // Test stable venue ID lookup
    const venue = await findVenueById(
      "goa_venue_001"
    );

    assert.ok(venue);

    assert.equal(
      venue.name,
      "Mock Garden Bistro"
    );

    logger.info("Venue ID lookup test passed");

    // Test geospatial search
    const nearby = await findNearbyVenues({
      destination: "goa",
      latitude: 15.4909,
      longitude: 73.8567,
      radiusKm: 2,
    });

    assert.ok(nearby.length > 0);

    assert.ok(
      nearby.every(
        (venue) => venue.distanceMeters <= 2000
      )
    );

    assert.ok(
      nearby.some(
        (venue) =>
          venue.venueId === "goa_venue_001"
      )
    );

    assert.ok(
      !nearby.some(
        (venue) =>
          venue.venueId === "goa_venue_006"
      )
    );

    logger.info("Geospatial search test passed");

    // Test budget and dietary filtering
    const candidates = await findNearbyVenues({
      destination: "goa",
      latitude: 15.4909,
      longitude: 73.8567,
      radiusKm: 2,
      category: "dinner",
      maxPriceMinor: 50000,
      dietaryTags: [
        "vegetarian",
        "vegan",
      ],
    });

    assert.ok(candidates.length > 0);

    assert.ok(
      candidates.every(
        (venue) =>
          venue.pricePerPersonMinor <= 50000
      )
    );

    assert.ok(
      candidates.every(
        (venue) =>
          venue.dietaryTags.includes("vegetarian") &&
          venue.dietaryTags.includes("vegan")
      )
    );

    assert.ok(
      candidates.some(
        (venue) =>
          venue.venueId === "goa_venue_001"
      )
    );

    assert.ok(
      !candidates.some(
        (venue) =>
          venue.venueId === "goa_venue_003"
      )
    );

    logger.info("Budget filtering test passed");
    logger.info("Dietary filtering test passed");

    // Prepare a valid input fixture
    const {
      _id,
      __v,
      createdAt,
      updatedAt,
      ...venueInput
    } = venue;

    assert.equal(
      venueInputSchema.safeParse(venueInput).success,
      true
    );

    // Reject invalid price
    const invalidPrice = venueInputSchema.safeParse({
      ...venueInput,
      pricePerPersonMinor: -100,
    });

    assert.equal(invalidPrice.success, false);

    // Reject invalid coordinates
    const invalidCoordinates =
      venueInputSchema.safeParse({
        ...venueInput,
        location: {
          type: "Point",
          coordinates: [200, 100],
        },
      });

    assert.equal(
      invalidCoordinates.success,
      false
    );

    // Reject unsupported dietary tags
    const invalidDiet = venueInputSchema.safeParse({
      ...venueInput,
      dietaryTags: ["unknown_tag"],
    });

    assert.equal(invalidDiet.success, false);

    // Reject invalid operating hours
    const invalidHours = venueInputSchema.safeParse({
      ...venueInput,
      hours: {
        open: "25:00",
        close: "22:00",
      },
    });

    assert.equal(invalidHours.success, false);

    // Reject duplicate dataset IDs
    const duplicateDataset =
      venueDatasetSchema.safeParse([
        venueInput,
        venueInput,
      ]);

    assert.equal(
      duplicateDataset.success,
      false
    );

    logger.info("Dataset validation tests passed");

    logger.info(
      {
        candidates: candidates.map((venue) => ({
          venueId: venue.venueId,
          name: venue.name,
          pricePerPersonMinor:
            venue.pricePerPersonMinor,
          distanceMeters:
            Math.round(venue.distanceMeters),
        })),
      },
      "Filtered venue results"
    );

    logger.info("All venue smoke tests passed");
  } catch (error) {
    logger.error(
      { err: error },
      "Venue module test failed"
    );

    process.exitCode = 1;
  } finally {
    await disconnectDB();
  }
};

await testVenueModule();