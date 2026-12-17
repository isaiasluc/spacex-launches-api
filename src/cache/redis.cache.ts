import type { CacheProvider } from './cache-provider';
import type { RedisConnection } from './redis-connection';

/** Cache no Redis, com os valores guardados como JSON. A conexão é gerida pelo RedisConnection. */
export class RedisCache implements CacheProvider {
  constructor(private readonly connection: RedisConnection) {}

  get<T>(key: string): Promise<T | undefined> {
    return this.connection.use(async (redis) => {
      const raw = await redis.get(key);
      return raw === null ? undefined : (JSON.parse(raw) as T);
    });
  }

  async set<T>(key: string, value: T, ttlSeconds: number): Promise<void> {
    await this.connection.use((redis) => redis.set(key, JSON.stringify(value), 'EX', ttlSeconds));
  }
}
