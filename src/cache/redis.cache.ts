import { Redis } from 'ioredis';
import type { CacheProvider } from './cache-provider';

export class RedisCache implements CacheProvider {
  constructor(private readonly redis: Redis) {}

  async get<T>(key: string): Promise<T | undefined> {
    const raw = await this.redis.get(key);
    return raw === null ? undefined : (JSON.parse(raw) as T);
  }

  async set<T>(key: string, value: T, ttlSeconds: number): Promise<void> {
    await this.redis.set(key, JSON.stringify(value), 'EX', ttlSeconds);
  }
}

/**
 * Cliente configurado para falhar rápido: se o Redis cair, os comandos erram na hora
 * (sem fila offline) e o FallbackCache assume. O ioredis segue tentando reconectar sozinho.
 */
export function createRedisClient(url: string): Redis {
  const redis = new Redis(url, {
    maxRetriesPerRequest: 1,
    enableOfflineQueue: false,
    commandTimeout: 500,
  });

  // Loga só a mudança de estado, para não encher o log a cada tentativa de reconexão.
  // Começa como 'unknown' para também avisar quando o servidor já sobe com o Redis fora.
  let state: 'unknown' | 'up' | 'down' = 'unknown';
  redis.on('ready', () => {
    state = 'up';
    console.log('Redis conectado');
  });
  redis.on('error', (error: Error) => {
    if (state !== 'down') {
      console.warn(
        'Redis indisponível, usando cache em memória:',
        error.message || (error as NodeJS.ErrnoException).code || error.name,
      );
    }
    state = 'down';
  });

  return redis;
}
