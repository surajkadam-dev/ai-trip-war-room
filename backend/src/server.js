import http from "node:http";

import app from "./app.js";
import { env } from "./config/env.js";
import logger from "./config/logger.js";

import {
  connectDB,
  disconnectDB,
} from "./config/database.js";

const server = http.createServer(app);

let isShuttingDown = false;

// Application startup
const startServer = async () => {
  try {
    await connectDB();

    server.listen(env.PORT, () => {
      logger.info(
        {
          port: env.PORT,
          environment: env.NODE_ENV,
        },
        "Server started successfully"
      );
    });
  } catch (error) {
    logger.fatal(
      { err: error },
      "Application startup failed"
    );

    process.exit(1);
  }
};

// HTTP server errors
server.on("error", async (error) => {
  logger.fatal({ err: error }, "HTTP server error");

  try {
    await disconnectDB();
  } finally {
    process.exit(1);
  }
});

// Graceful shutdown
const shutdown = (signal) => {
  if (isShuttingDown) return;

  isShuttingDown = true;

  logger.info(
    { signal },
    "Graceful shutdown initiated"
  );

  const timeout = setTimeout(() => {
    logger.error("Shutdown timeout exceeded");
    process.exit(1);
  }, 10000);

  timeout.unref();

  server.close(async (error) => {
    try {
      if (error) throw error;

      logger.info("HTTP server closed");

      await disconnectDB();

      clearTimeout(timeout);

      logger.info("Application shutdown completed");

      process.exit(0);
    } catch (error) {
      logger.error(
        { err: error },
        "Graceful shutdown failed"
      );

      process.exit(1);
    }
  });
};

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));

startServer();