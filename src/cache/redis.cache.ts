import { Redis } from 'ioredis';
import { logger } from '../lib/logger';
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
 * family: 0 aceita endereço IPv4 e IPv6. O ioredis usa só IPv4 por padrão, e a rede privada do
 * Railway (redis.railway.internal) pode responder só em IPv6: sem isso a conexão falha com ENOTFOUND.
 */
export function createRedisClient(url: string): Redis {
  const redis = new Redis(url, {
    maxRetriesPerRequest: 1,
    enableOfflineQueue: false,
    commandTimeout: 500,
    family: 0,
  });

  // Loga só a mudança de estado, para não encher o log a cada tentativa de reconexão.
  // Começa como 'unknown' para também avisar quando o servidor já sobe com o Redis fora.
  let state: 'unknown' | 'up' | 'down' = 'unknown';
  redis.on('ready', () => {
    state = 'up';
    logger.info('Redis conectado');
  });
  redis.on('error', (error: Error) => {
    if (state !== 'down') {
      const reason = error.message || (error as NodeJS.ErrnoException).code || error.name;
      logger.warn(`Redis indisponível, usando cache em memória: ${reason}`);
    }
    state = 'down';
  });

  return redis;
}
