import { z } from "zod";

import {
  TRIP_EVENT_TYPES,
  EVENT_ACTOR_TYPES,
  EVENT_CATEGORIES,
  EVENT_LIMITS,
} from "../../constants/event.constants.js";

const T = TRIP_EVENT_TYPES;

const objectId = z
  .string()
  .regex(/^[a-fA-F0-9]{24}$/)
  .transform((value) => value.toLowerCase());

const safeInteger = z
  .number()
  .int()
  .min(0)
  .max(Number.MAX_SAFE_INTEGER);

const dateTime = z
  .string()
  .datetime({ offset: true });

const conflictId = z
  .string()
  .trim()
  .min(1)
  .max(128);

const emptyPayload = z.object({}).strict();

const memberPayload = z.object({
  userId: objectId,
}).strict();

const itemPayload = z.object({
  itemId: objectId,
  positionVersion: safeInteger,
}).strict();

const votePayload = z.object({
  voteId: objectId,
  itemId: objectId.optional(),
}).strict();

const messagePayload = z.object({
  messageId: objectId,
}).strict();

export const EVENT_PAYLOAD_SCHEMAS = Object.freeze({
  [T.TRIP_CREATED]: z.object({
    destination: z.string().min(1).max(100),
  }).strict(),

  [T.TRIP_UPDATED]: z.object({
    changedFields: z.array(
      z.enum([
        "title",
        "description",
        "startDate",
        "endDate",
        "settings",
        "anchorLocation",
      ])
    ).min(1).max(10),
  }).strict(),

  [T.TRIP_FINALIZED]: z.object({
    finalBudgetMinor: safeInteger,
    boardVersion: safeInteger,
  }).strict(),

  [T.TRIP_COMPLETED]: emptyPayload,
  [T.TRIP_CANCELLED]: emptyPayload,

  [T.MEMBER_JOINED]: memberPayload,
  [T.MEMBER_LEFT]: memberPayload,
  [T.MEMBER_REMOVED]: memberPayload,

  [T.MEMBER_MUTED]: z.object({
    userId: objectId,
    mutedUntil: dateTime.nullable(),
  }).strict(),

  [T.MEMBER_UNMUTED]: memberPayload,

  [T.LEADER_TRANSFERRED]: z.object({
    previousLeaderId: objectId,
    newLeaderId: objectId,
  }).strict(),

  [T.ROOM_LOCKED]: emptyPayload,
  [T.ROOM_UNLOCKED]: emptyPayload,

  [T.ITEM_PINNED]: z.object({
    itemId: objectId,
    venueId: objectId,
    positionVersion: safeInteger,
  }).strict(),

  [T.ITEM_MOVED]: z.object({
    itemId: objectId,
    previousVersion: safeInteger,
    positionVersion: safeInteger,
    dayIndex: z.number().int().min(0).max(364),
    startTime: dateTime,
    endTime: dateTime,
  }).strict().refine(
    (data) =>
      Date.parse(data.endTime) >
      Date.parse(data.startTime) &&
      data.positionVersion ===
        data.previousVersion + 1,

    {
      message: "Invalid item movement",
    }
  ),

  [T.ITEM_UPDATED]: itemPayload,
  [T.ITEM_REMOVED]: itemPayload,
  [T.ITEM_LOCKED]: itemPayload,
  [T.ITEM_UNLOCKED]: itemPayload,

  [T.VOTE_OPENED]: z.object({
    voteId: objectId,
    itemId: objectId.optional(),
    closesAt: dateTime,
  }).strict(),

  [T.VOTE_CAST]: votePayload,

  [T.VOTE_RESOLVED]: z.object({
    voteId: objectId,
    itemId: objectId.optional(),
    winningVenueId: objectId.optional(),
    winningSplitType: z.enum([
      "equal",
      "weighted",
    ]).optional(),
  }).strict().refine(
    (data) =>
      Number(data.winningVenueId !== undefined) +
      Number(data.winningSplitType !== undefined) === 1,
    {
      message: "Exactly one winning choice is required",
    }
  ),

  [T.VOTE_CANCELLED]: votePayload,

  [T.CHAT_MESSAGE_SENT]: messagePayload,
  [T.CHAT_MESSAGE_DELETED]: messagePayload,

  [T.AI_QUESTION_ASKED]: z.object({
    questionId: z.string().min(1).max(128),
  }).strict(),

  [T.AI_SUGGESTION_GENERATED]: z.object({
    questionId: z.string().min(1).max(128),

    candidateVenueIds: z.array(
      objectId
    ).max(50),
  }).strict(),

  [T.CONFLICT_DETECTED]: z.object({
    conflictId,

    conflictType: z.enum([
      "overlap",
      "budgetBreach",
    ]),

    itemIds: z.array(
      objectId
    ).max(100),
  }).strict(),

  [T.CONFLICT_RESOLVED]: z.object({
    conflictId,

    resolutionType: z.enum([
      "vote",
      "manual",
      "automatic",
    ]),
  }).strict(),

  [T.BUDGET_UPDATED]: z.object({
    previousBudgetMinor: safeInteger,
    totalBudgetMinor: safeInteger,
  }).strict(),

  [T.BUDGET_SPLIT_UPDATED]: z.object({
    splitType: z.enum([
      "equal",
      "weighted",
    ]),
  }).strict(),

  [T.VERSION_CONFLICT]: z.object({
    itemId: objectId,
    expectedVersion: safeInteger,
    actualVersion: safeInteger,
  }).strict(),

  [T.STATE_RECONCILED]: z.object({
    clientBoardVersion: safeInteger,
    serverBoardVersion: safeInteger,
  }).strict(),

  [T.PRESENCE_PEAK_UPDATED]: z.object({
    concurrentParticipants: z
      .number()
      .int()
      .min(1)
      .max(50),
  }).strict(),
});

export const tripEventInputSchema = z
  .object({
    tripId: objectId,

    eventId: z
      .string()
      .trim()
      .min(1)
      .max(EVENT_LIMITS.MAX_EVENT_ID_LENGTH),

    eventType: z.enum(
      Object.values(TRIP_EVENT_TYPES)
    ),

    actorType: z.enum(
      Object.values(EVENT_ACTOR_TYPES)
    ),

    actorUserId: objectId
      .nullable()
      .default(null),

    correlationId: z
      .string()
      .trim()
      .min(1)
      .max(128)
      .nullable()
      .default(null),

    payload: z
      .record(z.string(), z.unknown())
      .default({}),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (
      data.actorType === EVENT_ACTOR_TYPES.USER &&
      !data.actorUserId
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["actorUserId"],
        message: "User events require an actor ID",
      });
    }

    if (
      data.actorType === EVENT_ACTOR_TYPES.SYSTEM &&
      data.actorUserId !== null
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["actorUserId"],
        message: "System events cannot have an actor ID",
      });
    }
  });

export const eventQuerySchema = z
  .object({
    afterSequence: z.coerce
      .number()
      .int()
      .min(0)
      .max(Number.MAX_SAFE_INTEGER)
      .default(0),

    limit: z.coerce
      .number()
      .int()
      .min(1)
      .max(EVENT_LIMITS.MAX_PAGE_SIZE)
      .default(EVENT_LIMITS.DEFAULT_PAGE_SIZE),

    category: z.enum(
      Object.values(EVENT_CATEGORIES)
    ).optional(),
  })
  .strict();