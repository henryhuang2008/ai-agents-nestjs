import Redis from "ioredis";
import { Client } from "pg";
import { z } from "zod";

const redisEnvironment = z.object({
  REDIS_URL: z.url().startsWith("redis://").default("redis://localhost:6379"),
});

const infrastructureEnvironment = redisEnvironment.extend({
  DATABASE_URL: z.url().startsWith("postgresql://").default(
    "postgresql://copilot:copilot@localhost:5432/copilot",
  ),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
});

export function validateRedisEnvironment(config: Record<string, unknown>): Record<string, unknown> {
  return { ...config, ...redisEnvironment.parse(config) };
}

export function validateInfrastructureEnvironment(
  config: Record<string, unknown>,
): Record<string, unknown> {
  return { ...config, ...infrastructureEnvironment.parse(config) };
}

export function redisConnectionOptions(redisUrl: string): {
  host: string;
  port: number;
  username?: string;
  password?: string;
  db: number;
} {
  const url = new URL(redisUrl);
  return {
    host: url.hostname,
    port: Number(url.port || 6379),
    username: url.username || undefined,
    password: url.password || undefined,
    db: Number(url.pathname.slice(1) || 0),
  };
}

export async function checkInfrastructure(databaseUrl: string, redisUrl: string): Promise<void> {
  const database = new Client({
    connectionString: databaseUrl,
    connectionTimeoutMillis: 3_000,
  });
  const redis = new Redis(redisUrl, {
    lazyConnect: true,
    connectTimeout: 3_000,
    maxRetriesPerRequest: 0,
    retryStrategy: () => null,
  });

  try {
    await database.connect();
    await database.query("SELECT 1");
    await redis.connect();
    await redis.ping();
  } finally {
    await Promise.allSettled([database.end(), redis.quit()]);
  }
}
