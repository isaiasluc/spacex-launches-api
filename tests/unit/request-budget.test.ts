import { describe, expect, it } from 'vitest';
import { MemoryRequestBudget } from '../../src/clients/launch-library/request-budget';

const HOUR = 60 * 60 * 1000;

describe('MemoryRequestBudget', () => {
  it('libera até o máximo de chamadas na janela', async () => {
    const budget = new MemoryRequestBudget(2, HOUR, () => 0);

    expect(await budget.tryConsume()).toBe(true);
    expect(await budget.tryConsume()).toBe(true);
    expect(await budget.tryConsume()).toBe(false);
  });

  it('libera de novo quando a chamada mais antiga sai da janela', async () => {
    let now = 0;
    const budget = new MemoryRequestBudget(1, HOUR, () => now);

    await budget.tryConsume();
    now = HOUR - 1;
    expect(await budget.tryConsume()).toBe(false);
    expect(await budget.retryAfterSeconds()).toBe(1);

    now = HOUR;
    expect(await budget.tryConsume()).toBe(true);
  });

  it('bloqueia pelo tempo indicado após um 429', async () => {
    let now = 0;
    const budget = new MemoryRequestBudget(10, HOUR, () => now);

    await budget.blockFor(60);
    expect(await budget.tryConsume()).toBe(false);
    expect(await budget.retryAfterSeconds()).toBe(60);

    now = 60_000;
    expect(await budget.tryConsume()).toBe(true);
  });
});
