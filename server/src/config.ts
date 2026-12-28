import path from "node:path";
import { config as loadEnv } from "dotenv";

loadEnv({ quiet: true });

function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    console.error(`Missing ${name}. Copy server/.env.example to server/.env and fill it in.`);
    process.exit(1);
  }
  return value;
}

export const config = {
  port: Number(process.env.PORT ?? 4000),
  databaseUrl: required("DATABASE_URL"),
  jwtSecret: required("JWT_SECRET"),
  redisUrl: process.env.REDIS_URL || undefined,
  clientDist: path.resolve(process.cwd(), process.env.CLIENT_DIST ?? "../client/dist"),
};
