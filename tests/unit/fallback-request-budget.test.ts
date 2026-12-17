import { describe, expect, it, vi } from 'vitest';
import { FallbackRequestBudget } from '../../src/clients/launch-library/fallback-request-budget';
import {
  MemoryRequestBudget,
  type RequestBudget,
} from '../../src/clients/launch-library/request-budget';

/** Orçamento principal falso: cada método é um vi.fn() que os testes configuram. */
function createPrimary() {
  return {
    tryConsume: vi.fn<RequestBudget['tryConsume']>().mockResolvedValue(true),
    blockFor: vi.fn<RequestBudget['blockFor']>().mockResolvedValue(undefined),
    retryAfterSeconds: vi.fn<RequestBudget['retryAfterSeconds']>().mockResolvedValue(30),
  } satisfies RequestBudget;
}

const redisDown = () => Promise.reject(new Error('Connection is closed.'));

describe('FallbackRequestBudget', () => {
  it('usa o orçamento principal quando ele responde', async () => {
    const primary = createPrimary();
    primary.tryConsume.mockResolvedValue(false);
    const fallback = new MemoryRequestBudget(10);
    const budget = new FallbackRequestBudget(primary, fallback);

    expect(await budget.tryConsume()).toBe(false);
    expect(await budget.retryAfterSeconds()).toBe(30);
    // A memória não foi tocada: ainda tem as 10 chamadas.
    for (let i = 0; i < 10; i++) expect(await fallback.tryConsume()).toBe(true);
  });

  it('cai para a memória quando o principal falha', async () => {
    const primary = createPrimary();
    primary.tryConsume.mockImplementation(redisDown);
    primary.retryAfterSeconds.mockImplementation(redisDown);
    const budget = new FallbackRequestBudget(primary, new MemoryRequestBudget(1, 60_000, () => 0));

    expect(await budget.tryConsume()).toBe(true);
    expect(await budget.tryConsume()).toBe(false);
    expect(await budget.retryAfterSeconds()).toBe(60);
  });

  it('um 429 bloqueia os dois, mesmo com o principal fora', async () => {
    const primary = createPrimary();
    primary.blockFor.mockImplementation(redisDown);
    primary.tryConsume.mockImplementation(redisDown);
    const budget = new FallbackRequestBudget(primary, new MemoryRequestBudget(10));

    await budget.blockFor(120);

    expect(primary.blockFor).toHaveBeenCalledWith(120);
    expect(await budget.tryConsume()).toBe(false);
  });
});
