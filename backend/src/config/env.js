import dotenv from "dotenv";
import { z } from "zod";

dotenv.config();

const envSchema = z.object({
  NODE_ENV: z
    .enum(["development", "production", "test"])
    .default("development"),

  PORT: z.coerce
    .number()
    .int()
    .min(1)
    .max(65535)
    .default(5000),

  CLIENT_URL: z.string().url(),

  LOG_LEVEL: z
    .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
    .default("info"),
   MONGO_URI:z.string().min(1),
   DB_MAX_POOL_SIZE: z.coerce
  .number()
  .int()
  .positive()
  .default(20),

DB_MIN_POOL_SIZE: z.coerce
  .number()
  .int()
  .nonnegative()
  .default(2),
JWT_ACCESS_SECRET: z.string().min(64),

JWT_ACCESS_EXPIRES_IN: z
  .enum(["5m", "10m", "15m", "30m", "1h"])
  .default("15m"),

JWT_ISSUER: z
  .string()
  .min(1)
  .default("ai-trip-war-room"),

JWT_AUDIENCE: z
  .string()
  .min(1)
  .default("ai-trip-war-room-client"),

REFRESH_TOKEN_EXPIRES_DAYS: z.coerce
  .number()
  .int()
  .min(1)
  .max(30)
  .default(7),

}).refine((data) => data.DB_MIN_POOL_SIZE <= data.DB_MAX_POOL_SIZE,
  {
    message: "Minimum pool size cannot exceed maximum pool size",
    path: ["DB_MIN_POOL_SIZE"],
  });

const result = envSchema.safeParse(process.env);

if (!result.success) {
  console.error(
    "Invalid environment variables:",
    result.error.flatten().fieldErrors
  );

  process.exit(1);
}

export const env = result.data;