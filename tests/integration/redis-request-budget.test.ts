import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createRedisClient, RedisConnection } from '../../src/cache/redis-connection';
import {
  BLOCKED_UNTIL_KEY,
  CALLS_KEY,
  RedisRequestBudget,
} from '../../src/clients/launch-library/redis-request-budget';

const HOUR = 60 * 60 * 1000;

/**
 * Roda contra um Redis de verdade, porque o orçamento depende de scripts Lua.
 * Sem REDIS_TEST_URL o teste é pulado. Use um Redis descartável: o teste apaga as chaves do orçamento.
 *   docker run --rm -d -p 6380:6379 redis:7-alpine
 *   REDIS_TEST_URL=redis://localhost:6380 npm test
 */
const url = process.env.REDIS_TEST_URL;

describe.skipIf(!url)('RedisRequestBudget (Redis real)', () => {
  const redis = createRedisClient(url ?? '');
  const connection = new RedisConnection(redis);
  let now = 1_000_000;
  const budget = (maxRequests: number) =>
    new RedisRequestBudget(connection, { maxRequests, now: () => now });

  beforeAll(async () => {
    await connection.use((r) => r.ping());
  });

  beforeEach(async () => {
    now = 1_000_000;
    await connection.use((r) => r.del(CALLS_KEY, BLOCKED_UNTIL_KEY));
  });

  afterAll(async () => {
    await connection.use((r) => r.del(CALLS_KEY, BLOCKED_UNTIL_KEY));
    await connection.close();
  });

  it('libera até o máximo de chamadas na janela', async () => {
    const api = budget(2);

    expect(await api.tryConsume()).toBe(true);
    expect(await api.tryConsume()).toBe(true);
    expect(await api.tryConsume()).toBe(false);
  });

  it('libera de novo quando a chamada mais antiga sai da janela', async () => {
    const api = budget(1);
    await api.tryConsume();

    now += HOUR - 1;
    expect(await api.tryConsume()).toBe(false);
    expect(await api.retryAfterSeconds()).toBe(1);

    now += 1;
    expect(await api.tryConsume()).toBe(true);
  });

  it('nunca libera mais que o máximo, mesmo com chamadas simultâneas', async () => {
    const api = budget(5);

    const results = await Promise.all(Array.from({ length: 20 }, () => api.tryConsume()));

    expect(results.filter(Boolean)).toHaveLength(5);
  });

  it('API e cron contam no mesmo lugar; o cron para antes e deixa a reserva para a API', async () => {
    const api = budget(14);
    const cron = budget(10);

    for (let i = 0; i < 10; i++) expect(await cron.tryConsume()).toBe(true);
    expect(await cron.tryConsume()).toBe(false);

    for (let i = 0; i < 4; i++) expect(await api.tryConsume()).toBe(true);
    expect(await api.tryConsume()).toBe(false);
  });

  it('um 429 bloqueia todos os processos pelo tempo indicado', async () => {
    const api = budget(14);
    const cron = budget(10);

    await cron.blockFor(120);
    expect(await api.tryConsume()).toBe(false);
    expect(await api.retryAfterSeconds()).toBe(120);

    now += 120_000;
    expect(await api.tryConsume()).toBe(true);
  });

  it('um 429 com espera menor não encurta o bloqueio atual', async () => {
    const api = budget(14);

    await api.blockFor(600);
    await api.blockFor(60);

    expect(await api.retryAfterSeconds()).toBe(600);
  });
});
