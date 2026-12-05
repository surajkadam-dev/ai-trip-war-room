import { readFile } from "node:fs/promises";

import {
  connectDB,
  disconnectDB,
} from "../src/config/database.js";

import { env } from "../src/config/env.js";
import logger from "../src/config/logger.js";

import { Venue } from
  "../src/modules/venue/venue.model.js";

import { venueDatasetSchema } from
  "../src/modules/venue/venue.validation.js";

const seedVenues = async () => {
  try {
    if (env.NODE_ENV !== "development") {
      throw new Error(
        "Venue seeding is allowed only in development"
      );
    }

    const datasetPath = new URL(
      "../datasets/goa/venues.json",
      import.meta.url
    );

    const rawData = await readFile(
      datasetPath,
      "utf-8"
    );

    const parsedData = JSON.parse(rawData);

    // Validate the entire dataset
    const venues = venueDatasetSchema.parse(
      parsedData
    );

    // Additional document-level validation
    for (const venue of venues) {
      await new Venue(venue).validate();
    }

    logger.info(
      { count: venues.length },
      "Venue dataset validation passed"
    );

    await connectDB();

    await Venue.init();

    const operations = venues.map((venue) => {
      const { venueId, ...data } = venue;

      return {
        updateOne: {
          filter: { venueId },

          update: {
            $set: data,
            $setOnInsert: { venueId },
          },

          upsert: true,
        },
      };
    });

    const result = await Venue.bulkWrite(
      operations,
      {
        ordered: true,
      }
    );

    logger.info(
      {
        matched: result.matchedCount,
        modified: result.modifiedCount,
        inserted: result.upsertedCount,
      },
      "Venue dataset seeded successfully"
    );
  } catch (error) {
    logger.error(
      { err: error },
      "Venue seeding failed"
    );

    process.exitCode = 1;
  } finally {
    await disconnectDB();
  }
};

await seedVenues();