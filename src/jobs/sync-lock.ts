import { randomUUID } from 'node:crypto';
import type { RedisConnection } from '../cache/redis-connection';

export const SYNC_LOCK_KEY = 'll2:sync:lock';

/** Só apaga a trava se ela ainda for nossa: depois de expirar, outra execução pode tê-la pegado. */
const RELEASE_SCRIPT = `
if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) end
return 0
`;

/**
 * Trava no Redis para nunca rodarem duas sincronizações ao mesmo tempo (uma execução lenta não
 * pode se sobrepor à seguinte). Expira sozinha, para um processo que morreu não travar o cron.
 */
export class SyncLock {
  constructor(
    private readonly connection: RedisConnection,
    private readonly ttlSeconds: number,
  ) {}

  /** Tenta pegar a trava. Devolve o token para liberar depois, ou undefined se já está em uso. */
  async acquire(): Promise<string | undefined> {
    const token = randomUUID();
    const result = await this.connection.use((redis) =>
      redis.set(SYNC_LOCK_KEY, token, 'EX', this.ttlSeconds, 'NX'),
    );
    return result === 'OK' ? token : undefined;
  }

  async release(token: string): Promise<void> {
    await this.connection.use((redis) => redis.eval(RELEASE_SCRIPT, 1, SYNC_LOCK_KEY, token));
  }
}
