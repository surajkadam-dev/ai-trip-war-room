import mongoose from "mongoose";
import { env } from "./env.js";
import logger from "./logger.js"

mongoose.connection.on("connected",()=>{
      logger.info("MongoDB connected");
})

mongoose.connection.on("disconnected", () => {
  logger.warn("MongoDB disconnected");
});

mongoose.connection.on("reconnected", () => {
  logger.info("MongoDB reconnected");
});

mongoose.connection.on("error", (error) => {
  logger.error({ err: error }, "MongoDB connection error");
});

export const connectDB = async () => {
  await mongoose.connect(env.MONGO_URI, {
    maxPoolSize: env.DB_MAX_POOL_SIZE,
    minPoolSize: env.DB_MIN_POOL_SIZE,
    serverSelectionTimeoutMS: 5000,
    connectTimeoutMS: 10000,
    socketTimeoutMS: 45000,
    maxIdleTimeMS: 60000,
    autoIndex: env.NODE_ENV !== "production",
  });
    logger.info(
    {
      database: mongoose.connection.name,
      host: mongoose.connection.host,
    },
    "Database initialized successfully"
  );
}

export const disconnectDB = async () => {
  await mongoose.disconnect();

  logger.info("Database connection closed");
};

export const isDatabaseConnected = () => {
  return mongoose.connection.readyState === 1;
};