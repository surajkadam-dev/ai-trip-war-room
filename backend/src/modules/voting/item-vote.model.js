import mongoose from "mongoose";

const { Schema, model } = mongoose;

const itemVoteSchema = new Schema(
  {
    voteId: {
      type: Schema.Types.ObjectId,
      ref: "Vote",
      required: true,
      immutable: true,
    },

    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      immutable: true,
    },

    optionId: {
      type: Schema.Types.ObjectId,
      required: true,
      immutable: true,
    },

    castAt: {
      type: Date,
      required: true,
      default: Date.now,
      immutable: true,
    },
  },
  {
    timestamps: true,
    collection: "item_votes",

    toJSON: {
      transform: (_doc, ret) => {
        delete ret.__v;

        return ret;
      },
    },
  }
);

// One ballot per participant per voting session
itemVoteSchema.index(
  {
    voteId: 1,
    userId: 1,
  },
  {
    unique: true,
  }
);

// Efficient vote counting
itemVoteSchema.index({
  voteId: 1,
  optionId: 1,
});

// Participant voting history
itemVoteSchema.index({
  userId: 1,
  castAt: -1,
});

export const ItemVote = model(
  "ItemVote",
  itemVoteSchema
);