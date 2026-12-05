import express from "express";
import cors from "cors";
import helmet from "helmet";
import pinoHttp from "pino-http";
import { rateLimit } from "express-rate-limit";
import cookieParser from "cookie-parser";
import apiRoutes from "./routes/index.js";
import { randomUUID } from "node:crypto";

import { env } from "./config/env.js";
import logger from "./config/logger.js";
import { isDatabaseConnected } from "./config/database.js";
import {
  notFound,
  errorHandler,
} from "./middlewares/error.middleware.js";


const app = express();

app.disable("x-powered-by");

// Request logging and request ID
app.use(
  pinoHttp({
    logger,
    genReqId: (req, res) => {
      const requestId = randomUUID();

      res.setHeader("X-Request-ID", requestId);

      return requestId;
    },
  })
);

// Security middleware
app.use(helmet());
app.use(cookieParser());

app.use(
  cors({
    origin: env.CLIENT_URL,
    credentials: true,
  })
);

// Body parsers
app.use(express.json({ limit: "1mb" }));

app.use(
  express.urlencoded({
    extended: false,
    limit: "1mb",
  })
);

app.use("/api/v1", apiRoutes);

// API rate limiting
app.use(
  "/api",
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 200,
    standardHeaders: true,
    legacyHeaders: false,
  })
);

// Health check
app.get("/health", (req, res) => {
  res.status(200).json({
    success: true,
    message: "AI Trip War Room API is running",
    uptime: process.uptime(),
    timestamp: new Date().toISOString(),
  });
});

// API version
app.get("/api/v1", (req, res) => {
  res.status(200).json({
    success: true,
    message: "AI Trip War Room API",
    version: "1.0.0",
  });
});

app.get("/health/ready", (req, res) => {
  const databaseConnected = isDatabaseConnected();

  return res.status(databaseConnected ? 200 : 503).json({
    success: databaseConnected,
    status: databaseConnected ? "ready" : "not_ready",
    services: {
      database: databaseConnected
        ? "connected"
        : "disconnected",
    },
    uptime: process.uptime(),
    timestamp: new Date().toISOString(),
  });
});

app.use(notFound);

app.use(errorHandler);



export default app;