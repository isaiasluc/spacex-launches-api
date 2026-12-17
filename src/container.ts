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
import { LaunchService } from './services/launch.service';

export interface ContainerOptions {
  /**
   * Teto de chamadas à LL2 na janela de 1 h, somando todos os processos (orçamento compartilhado).
   * A API usa o teto inteiro; o cron usa um teto menor para deixar a diferença para a API.
   */
  maxRequestsPerHour: number;
  ll2TimeoutMs: number;
}

export interface Container {
  launchService: LaunchService;
  /** Conexão com o Redis, se houver REDIS_URL. */
  redis: RedisConnection | undefined;
  close(): Promise<void>;
}

/**
 * Composição das dependências: o único lugar que conhece as implementações concretas.
 * Usado pela API (server.ts) e pelo cron de sincronização (jobs/sync-launches.ts).
 */
export function createContainer({ maxRequestsPerHour, ll2TimeoutMs }: ContainerOptions): Container {
  const redis = env.REDIS_URL ? new RedisConnection(createRedisClient(env.REDIS_URL)) : undefined;

  const cache: CacheProvider = redis
    ? new FallbackCache(new RedisCache(redis), new MemoryCache())
    : new MemoryCache();

  // Orçamento compartilhado entre API e cron; em memória se não houver Redis.
  const memoryBudget = new MemoryRequestBudget(maxRequestsPerHour);
  const budget: RequestBudget = redis
    ? new FallbackRequestBudget(
        new RedisRequestBudget(redis, { maxRequests: maxRequestsPerHour }),
        memoryBudget,
      )
    : memoryBudget;

  const client = new LaunchLibraryClient({
    baseURL: env.LL2_BASE_URL,
    timeoutMs: ll2TimeoutMs,
    budget,
    limiter: new ConcurrencyLimiter(env.LL2_MAX_CONCURRENCY, env.LL2_MAX_QUEUED),
  });

  return {
    launchService: new LaunchService(client, cache),
    redis,
    close: () => redis?.close() ?? Promise.resolve(),
  };
}
