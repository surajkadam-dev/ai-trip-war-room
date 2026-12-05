import { AppError } from "../../utils/app-error.js";

import { User } from "../user/user.model.js";
import { Venue } from "../venue/venue.model.js";

import {
  USER_STATUS,
} from "../../constants/user.constants.js";

import {
  VENUE_STATUS,
} from "../../constants/venue.constants.js";

import {
  INTERACTION_TYPES,
  RECOMMENDATION_WEIGHTS,
  RECOMMENDATION_LIMITS,
} from "../../constants/interaction.constants.js";

import {
  recommendationQuerySchema,
} from "./interaction.validation.js";

import {
  findUserInteractions,
  findPeerInteractions,
  findInteractionsForUsers,
} from "./interaction.repository.js";

import {
  clamp,
  buildVenuePreferences,
  buildCategoryPreferences,
  buildDestinationPreferences,
  toPreferenceVector,
  cosineSimilarity,
  groupInteractionsByUser,
} from "./recommendation.utils.js";

const calculateContentScore = ({
  venue,
  categoryPreferences,
  destinationPreferences,
  userPreferences,
}) => {
  const features = [
    `category:${venue.category}`,

    ...(venue.activityCategories ?? []).map(
      (category) => `activity:${category}`
    ),
  ];

  const maxCategoryScore = Math.max(
    0,
    ...categoryPreferences.values()
  );

  const maxDestinationScore = Math.max(
    0,
    ...destinationPreferences.values()
  );

  const categoryScore =
    maxCategoryScore > 0
      ? Math.max(
          ...features.map(
            (feature) =>
              categoryPreferences.get(feature) ?? 0
          )
        ) / maxCategoryScore
      : 0;

  const destinationScore =
    maxDestinationScore > 0
      ? (destinationPreferences.get(
          venue.destination
        ) ?? 0) / maxDestinationScore
      : 0;

  const preferredActivities =
    userPreferences.activityCategories ?? [];

  const venueActivities =
    venue.activityCategories ?? [];

  const matchedActivities =
    venueActivities.filter(
      (category) =>
        preferredActivities.includes(category)
    ).length;

  const profileScore =
    preferredActivities.length > 0
      ? matchedActivities /
        preferredActivities.length
      : 0;

  const qualityScore =
    (venue.rating / 5) * 0.7 +
    (venue.popularity / 100) * 0.3;

  const hasHistory =
    categoryPreferences.size > 0;

  const hasProfile =
    preferredActivities.length > 0;

  // Cold-start fallback
  if (!hasHistory && !hasProfile) {
    return clamp(qualityScore);
  }

  if (!hasHistory) {
    return clamp(
      profileScore * 0.8 +
      qualityScore * 0.2
    );
  }

  return clamp(
    categoryScore * 0.55 +
    destinationScore * 0.15 +
    profileScore * 0.2 +
    qualityScore * 0.1
  );
};

const calculateCollaborativeScore = ({
  venueId,
  similarUsers,
  peerPreferences,
}) => {
  let weightedScore = 0;
  let totalSimilarity = 0;

  for (const peer of similarUsers) {
    const preferences =
      peerPreferences.get(peer.userId);

    const preference =
      preferences?.get(String(venueId));

    totalSimilarity += peer.similarity;

    if (!preference || preference.score <= 0) {
      continue;
    }

    const maxPeerScore = Math.max(
      1,

      ...Array.from(
        preferences.values(),
        (item) => item.score
      )
    );

    weightedScore +=
      peer.similarity *
      (preference.score / maxPeerScore);
  }

  return totalSimilarity > 0
    ? clamp(weightedScore / totalSimilarity)
    : 0;
};

export const getPersonalizedRecommendations =
  async ({
    actorUserId,
    input = {},
  }) => {
    const result =
      recommendationQuerySchema.safeParse(input);

    if (!result.success) {
      throw new AppError(
        "Invalid recommendation request",
        400,
        "VALIDATION_ERROR",
        result.error.issues
      );
    }

    const { destination, limit } = result.data;

    const user = await User.findOne({
      _id: actorUserId,
      status: USER_STATUS.ACTIVE,
    }).lean();

    if (!user) {
      throw new AppError(
        "User not found or inactive",
        403,
        "RECOMMENDATION_NOT_ALLOWED"
      );
    }

    const now = new Date();

    const since = new Date(
      now.getTime() -
        RECOMMENDATION_LIMITS.MAX_HISTORY_DAYS *
          24 * 60 * 60 * 1000
    );

    const interactions =
      await findUserInteractions({
        userId: actorUserId,
        since,
      });

    const venuePreferences =
      buildVenuePreferences(interactions, now);

    const categoryPreferences =
      buildCategoryPreferences(venuePreferences);

    const destinationPreferences =
      buildDestinationPreferences(venuePreferences);

    const userVector =
      toPreferenceVector(venuePreferences);

    // Collect known co-travelers.
    const coTravelerIds = [
      ...new Set(
        interactions.flatMap(
          (interaction) =>
            (interaction.coTraveledWith ?? [])
              .map(String)
        )
      ),
    ];

    const coTravelerSet =
      new Set(coTravelerIds);

    // Discover potential similar users.
    const discoveredInteractions =
      await findPeerInteractions({
        userId: actorUserId,
        venueIds: [...userVector.keys()],
        coTravelerIds,
        since,
      });

    const discoveredUsers =
      groupInteractionsByUser(
        discoveredInteractions
      );

    // Load broader histories to discover venues
    // that the current user has not interacted with.
    const peerInteractions =
      await findInteractionsForUsers({
        userIds: [...discoveredUsers.keys()],
        since,
      });

    const groupedPeers =
      groupInteractionsByUser(peerInteractions);

    const activePeers = await User.find({
      _id: {
        $in: [...groupedPeers.keys()],
      },
      status: USER_STATUS.ACTIVE,
    })
      .select("_id")
      .lean();

    const activePeerIds = new Set(
      activePeers.map(
        (peer) => String(peer._id)
      )
    );

    const peerPreferences = new Map();
    const similarUsers = [];

    for (const [userId, history] of groupedPeers) {
      if (!activePeerIds.has(userId)) {
        continue;
      }

      const preferences =
        buildVenuePreferences(history, now);

      peerPreferences.set(
        userId,
        preferences
      );

      const peerVector =
        toPreferenceVector(preferences);

      const behaviouralSimilarity =
        cosineSimilarity(
          userVector,
          peerVector
        );

      const coTravelAffinity =
        coTravelerSet.has(userId) ? 0.2 : 0;

      const similarity = clamp(
        behaviouralSimilarity * 0.8 +
          coTravelAffinity
      );

      if (similarity > 0) {
        similarUsers.push({
          userId,
          similarity,
        });
      }
    }

    similarUsers.sort(
      (a, b) =>
        b.similarity - a.similarity ||
        a.userId.localeCompare(b.userId)
    );

    const selectedPeers =
      similarUsers.slice(
        0,
        RECOMMENDATION_LIMITS.MAX_SIMILAR_USERS
      );

    const filter = {
      status: VENUE_STATUS.ACTIVE,
    };

    if (destination) {
      filter.destination = destination;
    }

    const userPreferences =
      user.preferences ?? {};

    // Apply personal per-unit budget ceiling.
    if (userPreferences.budgetCeilingMinor != null) {
      filter.pricePerPersonMinor = {
        $lte: userPreferences.budgetCeilingMinor,
      };
    }

    const dislikedVenueIds = [];

    for (const [venueId, preference] of venuePreferences) {
      if (
        preference.explicitFeedback ===
        INTERACTION_TYPES.DISLIKE
      ) {
        dislikedVenueIds.push(venueId);
      }
    }

    if (dislikedVenueIds.length > 0) {
      filter._id = {
        $nin: dislikedVenueIds,
      };
    }

    const venues = await Venue.find(filter)
      .sort({
        venueId: 1,
      })
      .limit(
        RECOMMENDATION_LIMITS.MAX_CANDIDATES
      )
      .lean();

    const hasCollaborativeData =
      selectedPeers.length > 0;

    const recommendations = [];

    for (const venue of venues) {
      // Dietary filtering applies to food venues.
      const foodCategories = [
        "breakfast",
        "lunch",
        "dinner",
        "cafe",
      ];

      const requiredTags =
        userPreferences.dietaryTags ?? [];

      if (
        foodCategories.includes(venue.category) &&
        !requiredTags.every(
          (tag) =>
            (venue.dietaryTags ?? []).includes(tag)
        )
      ) {
        continue;
      }

      const contentScore =
        calculateContentScore({
          venue,
          categoryPreferences,
          destinationPreferences,
          userPreferences,
        });

      const collaborativeScore =
        calculateCollaborativeScore({
          venueId: venue._id,
          similarUsers: selectedPeers,
          peerPreferences,
        });

      const score = hasCollaborativeData
        ? contentScore *
            RECOMMENDATION_WEIGHTS.CONTENT_BASED +
          collaborativeScore *
            RECOMMENDATION_WEIGHTS.COLLABORATIVE
        : contentScore;

      recommendations.push({
        venue: {
          _id: venue._id,
          venueId: venue.venueId,
          name: venue.name,
          destination: venue.destination,
          category: venue.category,
          activityCategories:
            venue.activityCategories,
          pricePerPersonMinor:
            venue.pricePerPersonMinor,
          priceUnit: venue.priceUnit,
          currency: venue.currency,
          rating: venue.rating,
          imageUrl: venue.imageUrl,
        },

        score,

        scores: {
          contentBased: contentScore,
          collaborative: collaborativeScore,
        },
      });
    }

    recommendations.sort(
      (a, b) =>
        b.score - a.score ||
        a.venue.venueId.localeCompare(
          b.venue.venueId
        )
    );

    return {
      recommendations:
        recommendations
          .slice(0, limit)
          .map((item) => ({
            ...item,

            score: Number(
              item.score.toFixed(4)
            ),

            scores: {
              contentBased: Number(
                item.scores.contentBased.toFixed(4)
              ),

              collaborative: Number(
                item.scores.collaborative.toFixed(4)
              ),
            },
          })),

      metadata: {
        strategy: hasCollaborativeData
          ? "hybrid"
          : "content_based",

        interactionCount:
          interactions.length,

        similarUserCount:
          selectedPeers.length,

        coldStart:
          venuePreferences.size === 0,

        generatedAt: now,
      },
    };
  };