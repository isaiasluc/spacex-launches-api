import { describe, expect, it } from 'vitest';
import { RequestBudget } from '../../src/clients/launch-library/request-budget';

const HOUR = 60 * 60 * 1000;

describe('RequestBudget', () => {
  it('libera até o máximo de chamadas na janela', () => {
    const budget = new RequestBudget(2, HOUR, () => 0);

    expect(budget.tryConsume()).toBe(true);
    expect(budget.tryConsume()).toBe(true);
    expect(budget.tryConsume()).toBe(false);
  });

  it('libera de novo quando a chamada mais antiga sai da janela', () => {
    let now = 0;
    const budget = new RequestBudget(1, HOUR, () => now);

    budget.tryConsume();
    now = HOUR - 1;
    expect(budget.tryConsume()).toBe(false);
    expect(budget.retryAfterSeconds()).toBe(1);

    now = HOUR;
    expect(budget.tryConsume()).toBe(true);
  });

  it('bloqueia pelo tempo indicado após um 429', () => {
    let now = 0;
    const budget = new RequestBudget(10, HOUR, () => now);

    budget.blockFor(60);
    expect(budget.tryConsume()).toBe(false);
    expect(budget.retryAfterSeconds()).toBe(60);

    now = 60_000;
    expect(budget.tryConsume()).toBe(true);
  });
});
