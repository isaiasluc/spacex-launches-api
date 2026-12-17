import { createApp } from './app';
import type { CacheProvider } from './cache/cache-provider';
import { FallbackCache } from './cache/fallback.cache';
import { MemoryCache } from './cache/memory.cache';
import { RedisCache } from './cache/redis.cache';
import { createRedisClient, RedisConnection } from './cache/redis-connection';
import { FallbackRequestBudget } from './clients/launch-library/fallback-request-budget';
import { LaunchLibraryClient } from './clients/launch-library/launch-library.client';
import { RedisRequestBudget } from './clients/launch-library/redis-request-budget';
import { MemoryRequestBudget, type RequestBudget } from './clients/launch-library/request-budget';
import { env } from './config/env';
import { ConcurrencyLimiter } from './lib/concurrency-limiter';
import { logger } from './lib/logger';
import { LaunchService } from './services/launch.service';

// Composição das dependências: o único lugar que conhece as implementações concretas.
const redis = env.REDIS_URL ? new RedisConnection(createRedisClient(env.REDIS_URL)) : undefined;

const cache: CacheProvider = redis
  ? new FallbackCache(new RedisCache(redis), new MemoryCache())
  : new MemoryCache();

// Orçamento compartilhado com o cron de sincronização; em memória se não houver Redis.
const memoryBudget = new MemoryRequestBudget(env.LL2_MAX_REQUESTS_PER_HOUR);
const budget: RequestBudget = redis
  ? new FallbackRequestBudget(
      new RedisRequestBudget(redis, { maxRequests: env.LL2_MAX_REQUESTS_PER_HOUR }),
      memoryBudget,
    )
  : memoryBudget;

const client = new LaunchLibraryClient({
  baseURL: env.LL2_BASE_URL,
  timeoutMs: env.LL2_TIMEOUT_MS,
  budget,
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
    void (redis?.close() ?? Promise.resolve()).finally(() => process.exit(0));
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
