import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createRedisClient, RedisConnection } from '../../src/cache/redis-connection';
import { SYNC_LOCK_KEY, SyncLock } from '../../src/jobs/sync-lock';

/** Roda contra um Redis de verdade (ver redis-request-budget.test.ts). */
const url = process.env.REDIS_TEST_URL;

describe.skipIf(!url)('SyncLock (Redis real)', () => {
  const connection = new RedisConnection(createRedisClient(url ?? ''));
  const lock = new SyncLock(connection, 60);

  beforeEach(async () => {
    await connection.use((r) => r.del(SYNC_LOCK_KEY));
  });

  afterAll(async () => {
    await connection.use((r) => r.del(SYNC_LOCK_KEY));
    await connection.close();
  });

  it('só uma execução pega a trava; depois de liberada, outra pode pegar', async () => {
    const first = await lock.acquire();
    expect(first).toBeDefined();
    expect(await lock.acquire()).toBeUndefined();

    await lock.release(first ?? '');
    expect(await lock.acquire()).toBeDefined();
  });

  it('a trava expira sozinha', async () => {
    await lock.acquire();

    expect(await connection.use((r) => r.ttl(SYNC_LOCK_KEY))).toBeGreaterThan(55);
  });

  it('não libera a trava de outra execução', async () => {
    await lock.acquire();

    await lock.release('token-de-outra-execucao');

    expect(await lock.acquire()).toBeUndefined();
  });
});
