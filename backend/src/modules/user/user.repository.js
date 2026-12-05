import { User } from "./user.model.js";

export const createUser = async (
  data,
  dbSession = null
) => {
  const user = new User(data);

  return user.save({
    session: dbSession,
  });
};

export const findUserByEmail = async (
  email,
  dbSession = null
) => {
  return User.findOne({
    email: email.trim().toLowerCase(),
  })
    .session(dbSession)
    .lean();
};

export const findUserByEmailWithPassword = async (
  email,
  dbSession = null
) => {
  return User.findOne({
    email: email.trim().toLowerCase(),
  })
    .select("+passwordHash")
    .session(dbSession)
    .lean();
};

export const findUserById = async (
  userId,
  dbSession = null
) => {
  return User.findById(userId)
    .session(dbSession)
    .lean();
};

export const updateLastLogin = async (
  userId,
  dbSession = null
) => {
  return User.updateOne(
    { _id: userId },

    {
      $set: {
        lastLoginAt: new Date(),
      },
    },

    {
      session: dbSession,
      runValidators: true,
    }
  );
};

// Serialize authentication mutations
// belonging to the same user.
export const acquireAuthMutationGuard = async (
  userId,
  dbSession
) => {
  if (!dbSession?.inTransaction()) {
    throw new Error(
      "Authentication mutation guard requires an active transaction"
    );
  }

  return User.updateOne(
    {
      _id: userId,
    },

    {
      $inc: {
        authMutationVersion: 1,
      },
    },

    {
      session: dbSession,
      timestamps: false,
    }
  );
};