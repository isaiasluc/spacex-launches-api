import type { Redis } from 'ioredis';
import { createApp } from './app';
import type { CacheProvider } from './cache/cache-provider';
import { FallbackCache } from './cache/fallback.cache';
import { MemoryCache } from './cache/memory.cache';
import { createRedisClient, RedisCache } from './cache/redis.cache';
import { LaunchLibraryClient } from './clients/launch-library/launch-library.client';
import { RequestBudget } from './clients/launch-library/request-budget';
import { env } from './config/env';
import { ConcurrencyLimiter } from './lib/concurrency-limiter';
import { logger } from './lib/logger';
import { LaunchService } from './services/launch.service';

// Composição das dependências: o único lugar que conhece as implementações concretas.
const redis: Redis | undefined = env.REDIS_URL ? createRedisClient(env.REDIS_URL) : undefined;
const redisCache = redis ? new RedisCache(redis) : undefined;
const cache: CacheProvider = redisCache
  ? new FallbackCache(redisCache, new MemoryCache())
  : new MemoryCache();

const client = new LaunchLibraryClient({
  baseURL: env.LL2_BASE_URL,
  timeoutMs: env.LL2_TIMEOUT_MS,
  budget: new RequestBudget(env.LL2_MAX_REQUESTS_PER_HOUR),
  limiter: new ConcurrencyLimiter(env.LL2_MAX_CONCURRENCY, env.LL2_MAX_QUEUED),
});
const launchService = new LaunchService(client, cache);

const app = createApp({ launchService });

const server = app.listen(env.PORT, () => {
  logger.info(
    `API rodando em http://localhost:${env.PORT} (${env.NODE_ENV}, cache: ${redis ? 'redis + memória' : 'memória'})`,
  );
});

function shutdown(signal: string): void {
  logger.info(`${signal} recebido, encerrando...`);
  server.close(() => {
    void (redisCache?.close() ?? Promise.resolve()).finally(() => process.exit(0));
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
