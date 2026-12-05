import {
  INTERACTION_TYPES,
  INTERACTION_WEIGHTS,
} from "../../constants/interaction.constants.js";

export const clamp = (value, min = 0, max = 1) =>
  Math.min(max, Math.max(min, value));

export const getRecencyFactor = (
  createdAt,
  now = new Date()
) => {
  const ageInDays = Math.max(
    0,
    (now.getTime() -
      new Date(createdAt).getTime()) /
      (1000 * 60 * 60 * 24)
  );

  // Behavioural influence halves every 90 days.
  return Math.pow(0.5, ageInDays / 90);
};

export const buildVenuePreferences = (
  interactions,
  now = new Date()
) => {
  const sorted = [...interactions].sort(
    (a, b) =>
      new Date(b.createdAt).getTime() -
        new Date(a.createdAt).getTime() ||
      String(b._id).localeCompare(String(a._id))
  );

  const preferences = new Map();

  for (const interaction of sorted) {
    const venueId = String(interaction.venueId);

    if (!preferences.has(venueId)) {
      preferences.set(venueId, {
        score: 0,
        explicitFeedback: null,
        seenTypes: new Set(),
        destination: interaction.destination,
        category: interaction.category,
        activityCategories:
          interaction.activityCategories ?? [],
      });
    }

    const preference = preferences.get(venueId);
    const type = interaction.interactionType;

    const recency = getRecencyFactor(
      interaction.createdAt,
      now
    );

    if (
      type === INTERACTION_TYPES.LIKE ||
      type === INTERACTION_TYPES.DISLIKE
    ) {
      // The latest explicit feedback wins.
      if (preference.explicitFeedback === null) {
        preference.explicitFeedback = type;

        preference.score +=
          INTERACTION_WEIGHTS[type] * recency;
      }

      continue;
    }

    // Avoid repeated views and duplicate
    // behavioural signals inflating the score.
    if (preference.seenTypes.has(type)) {
      continue;
    }

    preference.seenTypes.add(type);

    preference.score +=
      INTERACTION_WEIGHTS[type] * recency;
  }

  for (const preference of preferences.values()) {
    if (
      preference.explicitFeedback ===
      INTERACTION_TYPES.DISLIKE
    ) {
      preference.score = 0;
    } else {
      preference.score = Math.max(
        0,
        preference.score
      );
    }
  }

  return preferences;
};

export const buildCategoryPreferences = (
  venuePreferences
) => {
  const categories = new Map();

  for (const preference of venuePreferences.values()) {
    if (preference.score <= 0) {
      continue;
    }

    const features = new Set([
      `category:${preference.category}`,
      ...preference.activityCategories.map(
        (category) => `activity:${category}`
      ),
    ]);

    for (const feature of features) {
      categories.set(
        feature,

        (categories.get(feature) ?? 0) +
          preference.score / features.size
      );
    }
  }

  return categories;
};

export const buildDestinationPreferences = (
  venuePreferences
) => {
  const destinations = new Map();

  for (const preference of venuePreferences.values()) {
    if (preference.score <= 0) {
      continue;
    }

    destinations.set(
      preference.destination,

      (destinations.get(
        preference.destination
      ) ?? 0) + preference.score
    );
  }

  return destinations;
};

export const toPreferenceVector = (
  venuePreferences
) => {
  const vector = new Map();

  for (const [venueId, preference] of venuePreferences) {
    if (preference.score > 0) {
      vector.set(venueId, preference.score);
    }
  }

  return vector;
};

export const cosineSimilarity = (
  vectorA,
  vectorB
) => {
  let dotProduct = 0;
  let magnitudeA = 0;
  let magnitudeB = 0;

  for (const [key, value] of vectorA) {
    dotProduct +=
      value * (vectorB.get(key) ?? 0);

    magnitudeA += value * value;
  }

  for (const value of vectorB.values()) {
    magnitudeB += value * value;
  }

  if (magnitudeA === 0 || magnitudeB === 0) {
    return 0;
  }

  return clamp(
    dotProduct /
      (Math.sqrt(magnitudeA) *
        Math.sqrt(magnitudeB))
  );
};

export const groupInteractionsByUser = (
  interactions
) => {
  const grouped = new Map();

  for (const interaction of interactions) {
    const userId = String(interaction.userId);

    if (!grouped.has(userId)) {
      grouped.set(userId, []);
    }

    grouped.get(userId).push(interaction);
  }

  return grouped;
};

export const calculatePrecisionAtK = ({
  recommendedIds,
  relevantIds,
  k = 5,
}) => {
  if (!Number.isInteger(k) || k < 1) {
    throw new RangeError("Invalid value of k");
  }

  const relevant = new Set(
    relevantIds.map(String)
  );

  const recommended = [
    ...new Set(recommendedIds.map(String)),
  ].slice(0, k);

  const hits = recommended.filter(
    (id) => relevant.has(id)
  ).length;

  return hits / k;
};