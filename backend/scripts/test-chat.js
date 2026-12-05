import assert from "node:assert/strict";
import bcrypt from "bcryptjs";
import mongoose from "mongoose";

import { randomUUID } from "node:crypto";

import {
  connectDB,
  disconnectDB,
} from "../src/config/database.js";

import { env } from "../src/config/env.js";
import logger from "../src/config/logger.js";

import { User } from
  "../src/modules/user/user.model.js";

import { Trip } from
  "../src/modules/trip/trip.model.js";

import { TripMember } from
  "../src/modules/trip/trip.member.model.js";

import { ChatMessage } from
  "../src/modules/chat/chat-message.model.js";

import {
  TRIP_ROLES,
} from "../src/constants/roles.js";

import {
  MESSAGE_TYPES,
  SYSTEM_MESSAGE_TYPES,
  CONFLICT_TYPES,
} from "../src/constants/chat.constants.js";

import {
  sendChatMessage,
  getChatHistory,
  reactToMessage,
  unreactToMessage,
  deleteChatMessage,
  createAIAnswerMessage,
  createSystemMessage,
  createConflictMessage,
} from "../src/modules/chat/chat.service.js";

const testChat = async () => {
  const userIds = [];
  let tripId;

  try {
    if (env.NODE_ENV !== "development") {
      throw new Error(
        "This script is for development only"
      );
    }

    await connectDB();

    await Promise.all([
      User.init(),
      Trip.init(),
      TripMember.init(),
      ChatMessage.init(),
    ]);

    const passwordHash = await bcrypt.hash(
      "TestPassword@123",
      12
    );

    const users = [];

    for (let i = 0; i < 4; i++) {
      const user = await User.create({
        name: `Chat Test User ${i + 1}`,

        email:
          `chat-${randomUUID()}@example.com`,

        passwordHash,
      });

      users.push(user);
      userIds.push(user._id);
    }

    const [
      leader,
      planner,
      viewer,
      outsider,
    ] = users;

    const trip = await Trip.create({
      title: "Chat Module Test Trip",
      destination: "goa",

      anchorLocation: {
        type: "Point",
        coordinates: [73.8567, 15.4909],
      },

      startDate: new Date(
        "2030-01-10T00:00:00+05:30"
      ),

      endDate: new Date(
        "2030-01-13T23:59:59+05:30"
      ),

      createdBy: leader._id,
      leaderUserId: leader._id,

      totalBudgetMinor: 2000000,
    });

    tripId = trip._id;

    await TripMember.create([
      {
        tripId,
        userId: leader._id,
        role: TRIP_ROLES.LEADER,
      },
      {
        tripId,
        userId: planner._id,
        role: TRIP_ROLES.PLANNER,
      },
      {
        tripId,
        userId: viewer._id,
        role: TRIP_ROLES.VIEWER,
      },
    ]);

    // 1. Send normal chat message
    const input = {
      body: "Let's visit the beach tomorrow.",
      clientMessageId: randomUUID(),
    };

    const sent = await sendChatMessage({
      tripId,
      actorUserId: planner._id,
      input,
    });

    const messageId = sent.message._id;

    assert.equal(sent.duplicate, false);

    assert.equal(
      sent.message.messageType,
      MESSAGE_TYPES.CHAT
    );

    logger.info(
      "Chat message creation test passed"
    );

    // 2. Sequential duplicate protection
    const duplicate = await sendChatMessage({
      tripId,
      actorUserId: planner._id,
      input,
    });

    assert.equal(duplicate.duplicate, true);

    assert.equal(
      String(duplicate.message._id),
      String(messageId)
    );

    logger.info(
      "Message idempotency test passed"
    );

    // 3. Reusing UUID with different content
    await assert.rejects(
      () =>
        sendChatMessage({
          tripId,
          actorUserId: planner._id,

          input: {
            ...input,
            body: "Different message",
          },
        }),

      (error) =>
        error.code ===
        "CHAT_IDEMPOTENCY_CONFLICT"
    );

    logger.info(
      "Idempotency conflict test passed"
    );

    // 4. Concurrent duplicate submissions
    const concurrentInput = {
      body: "Concurrent test message",
      clientMessageId: randomUUID(),
    };

    const concurrent =
      await Promise.all([
        sendChatMessage({
          tripId,
          actorUserId: planner._id,
          input: concurrentInput,
        }),

        sendChatMessage({
          tripId,
          actorUserId: planner._id,
          input: concurrentInput,
        }),
      ]);

    assert.equal(
      String(concurrent[0].message._id),
      String(concurrent[1].message._id)
    );

    assert.equal(
      concurrent.filter(
        (result) => !result.duplicate
      ).length,
      1
    );

    logger.info(
      "Concurrent message protection passed"
    );

    // 5. Unauthorized user protection
    await assert.rejects(
      () =>
        sendChatMessage({
          tripId,
          actorUserId: outsider._id,

          input: {
            body: "Unauthorized message",
            clientMessageId: randomUUID(),
          },
        }),

      (error) => error.statusCode === 403
    );

    // Viewer cannot send messages
    await assert.rejects(
      () =>
        sendChatMessage({
          tripId,
          actorUserId: viewer._id,

          input: {
            body: "Viewer message",
            clientMessageId: randomUUID(),
          },
        }),

      (error) => error.statusCode === 403
    );

    // Outsider cannot read messages
    await assert.rejects(
      () =>
        getChatHistory({
          tripId,
          actorUserId: outsider._id,
        }),

      (error) => error.statusCode === 403
    );

    logger.info(
      "Chat authorization tests passed"
    );

    // 6. Invalid message validation
    await assert.rejects(
      () =>
        sendChatMessage({
          tripId,
          actorUserId: planner._id,

          input: {
            body: "   ",
            clientMessageId: randomUUID(),
          },
        }),

      (error) => error.statusCode === 400
    );

    logger.info(
      "Message validation test passed"
    );

    // 7. Reply to existing message
    const reply = await sendChatMessage({
      tripId,
      actorUserId: leader._id,

      input: {
        body: "That sounds good!",
        clientMessageId: randomUUID(),
        replyToMessageId: String(messageId),
      },
    });

    assert.equal(
      String(reply.message.replyToMessageId),
      String(messageId)
    );

    // Reject unknown reply target
    await assert.rejects(
      () =>
        sendChatMessage({
          tripId,
          actorUserId: leader._id,

          input: {
            body: "Invalid reply",
            clientMessageId: randomUUID(),

            replyToMessageId: String(
              new mongoose.Types.ObjectId()
            ),
          },
        }),

      (error) =>
        error.code === "CHAT_INVALID_REPLY"
    );

    logger.info(
      "Message reply tests passed"
    );

    // 8. Concurrent reactions
    await Promise.all([
      reactToMessage({
        tripId,
        messageId,
        actorUserId: leader._id,

        input: {
          emoji: "👍",
        },
      }),

      reactToMessage({
        tripId,
        messageId,
        actorUserId: planner._id,

        input: {
          emoji: "❤️",
        },
      }),
    ]);

    const reacted =
      await ChatMessage.findById(messageId);

    assert.equal(
      reacted.reactions.length,
      2
    );

    logger.info(
      "Concurrent reaction test passed"
    );

    // 9. Replace existing reaction
    const replaced = await reactToMessage({
      tripId,
      messageId,
      actorUserId: leader._id,

      input: {
        emoji: "🔥",
      },
    });

    assert.equal(
      replaced.reactions.length,
      2
    );

    const leaderReaction =
      replaced.reactions.find(
        (reaction) =>
          String(reaction.userId) ===
          String(leader._id)
      );

    assert.equal(
      leaderReaction.emoji,
      "🔥"
    );

    logger.info(
      "Reaction replacement test passed"
    );

    // 10. Remove reaction
    const unreacted =
      await unreactToMessage({
        tripId,
        messageId,
        actorUserId: planner._id,
      });

    assert.equal(
      unreacted.reactions.length,
      1
    );

    logger.info(
      "Reaction removal test passed"
    );

    // 11. AI-generated message
    const aiMessage =
      await createAIAnswerMessage({
        tripId,

        body:
          "Mock Garden Bistro matches the vegetarian preference.",

        sources: [
          {
            datasetVenueId: "goa_venue_001",
            venueName: "Mock Garden Bistro",
          },
        ],
      });

    assert.equal(
      aiMessage.messageType,
      MESSAGE_TYPES.AI_ANSWER
    );

    assert.equal(aiMessage.userId, null);

    assert.equal(
      aiMessage.metadata.aiSources.length,
      1
    );

    logger.info(
      "AI answer message test passed"
    );

    // 12. System-generated message
    const systemMessage =
      await createSystemMessage({
        tripId,

        body:
          "A new participant joined the trip.",

        event:
          SYSTEM_MESSAGE_TYPES.MEMBER_JOINED,

        relatedUserId: planner._id,
      });

    assert.equal(
      systemMessage.messageType,
      MESSAGE_TYPES.SYSTEM
    );

    logger.info(
      "System message test passed"
    );

    // 13. Conflict notification
    const conflictMessage =
      await createConflictMessage({
        tripId,

        body:
          "Two itinerary activities overlap.",

        conflictType:
          CONFLICT_TYPES.TIME_OVERLAP,
      });

    assert.equal(
      conflictMessage.messageType,
      MESSAGE_TYPES.CONFLICT
    );

    logger.info(
      "Conflict message test passed"
    );

    // 14. Create additional messages
    for (let i = 0; i < 12; i++) {
      await sendChatMessage({
        tripId,
        actorUserId: planner._id,

        input: {
          body: `Pagination test message ${i}`,
          clientMessageId: randomUUID(),
        },
      });
    }

    // TEST ONLY:
    // Force equal timestamps to verify
    // the ObjectId pagination tie-breaker.
    await ChatMessage.collection.updateMany(
      { tripId },
      {
        $set: {
          createdAt: new Date(
            "2030-01-10T13:30:00.000Z"
          ),
        },
      }
    );

    // 15. Cursor pagination
    const collectedIds = new Set();

    let cursor;
    let hasMore = true;
    let pageCount = 0;

    while (hasMore) {
      const page = await getChatHistory({
        tripId,
        actorUserId: viewer._id,

        input: {
          limit: 5,
          cursor,
        },
      });

      pageCount++;

      assert.ok(
        pageCount <= 20,
        "Pagination failed to terminate"
      );

      assert.ok(
        page.messages.length <= 5
      );

      for (const message of page.messages) {
        const id = String(message._id);

        assert.equal(
          collectedIds.has(id),
          false,
          "Duplicate paginated message"
        );

        collectedIds.add(id);
      }

      hasMore = page.pagination.hasMore;

      cursor =
        page.pagination.nextCursor ??
        undefined;
    }

    const databaseCount =
      await ChatMessage.countDocuments({
        tripId,
      });

    assert.equal(
      collectedIds.size,
      databaseCount
    );

    logger.info(
      {
        pages: pageCount,
        messages: collectedIds.size,
      },
      "Cursor pagination test passed"
    );

    // 16. Invalid cursor protection
    await assert.rejects(
      () =>
        getChatHistory({
          tripId,
          actorUserId: planner._id,

          input: {
            cursor: "invalid-cursor",
          },
        }),

      (error) =>
        error.code === "CHAT_INVALID_CURSOR"
    );

    logger.info(
      "Invalid cursor test passed"
    );

    // 17. Muted participant protection
    await TripMember.updateOne(
      {
        tripId,
        userId: planner._id,
      },
      {
        $set: {
          isMuted: true,
        },
      }
    );

    await assert.rejects(
      () =>
        sendChatMessage({
          tripId,
          actorUserId: planner._id,

          input: {
            body: "Muted participant message",
            clientMessageId: randomUUID(),
          },
        }),

      (error) =>
        error.code === "CHAT_MEMBER_MUTED"
    );

    await TripMember.updateOne(
      {
        tripId,
        userId: planner._id,
      },
      {
        $set: {
          isMuted: false,
        },
      }
    );

    logger.info(
      "Muted participant test passed"
    );

    // 18. Unauthorized deletion
    await assert.rejects(
      () =>
        deleteChatMessage({
          tripId,
          messageId: reply.message._id,
          actorUserId: planner._id,
        }),

      (error) => error.statusCode === 403
    );

    logger.info(
      "Unauthorized deletion test passed"
    );

    // 19. Leader moderation
    const deleted =
      await deleteChatMessage({
        tripId,
        messageId,
        actorUserId: leader._id,
      });

    assert.equal(deleted.isDeleted, true);
    assert.equal(deleted.body, null);
    assert.equal(deleted.reactions.length, 0);

    // Verify history also hides deleted body
    const history = await getChatHistory({
      tripId,
      actorUserId: viewer._id,

      input: {
        limit: 100,
      },
    });

    const deletedInHistory =
      history.messages.find(
        (message) =>
          String(message._id) ===
          String(messageId)
      );

    assert.equal(
      deletedInHistory.body,
      null
    );

    // Cannot react to deleted message
    await assert.rejects(
      () =>
        reactToMessage({
          tripId,
          messageId,
          actorUserId: planner._id,

          input: {
            emoji: "👍",
          },
        }),

      (error) =>
        error.code === "CHAT_MESSAGE_DELETED"
    );

    logger.info(
      "Soft deletion and moderation tests passed"
    );

    logger.info(
      "All chat smoke tests passed"
    );
  } catch (error) {
    logger.error(
      { err: error },
      "Chat module test failed"
    );

    process.exitCode = 1;
  } finally {
    try {
      if (tripId) {
        await ChatMessage.deleteMany({
          tripId,
        });

        await TripMember.deleteMany({
          tripId,
        });

        await Trip.deleteOne({
          _id: tripId,
        });
      }

      if (userIds.length > 0) {
        await User.deleteMany({
          _id: {
            $in: userIds,
          },
        });
      }
    } finally {
      await disconnectDB();
    }
  }
};

await testChat();