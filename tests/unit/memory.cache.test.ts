import { describe, expect, it } from 'vitest';
import { MemoryCache } from '../../src/cache/memory.cache';

describe('MemoryCache', () => {
  it('devolve o valor até o TTL vencer', async () => {
    let now = 0;
    const cache = new MemoryCache(() => now);

    await cache.set('key', { a: 1 }, 10);
    expect(await cache.get('key')).toEqual({ a: 1 });

    now = 9_999;
    expect(await cache.get('key')).toEqual({ a: 1 });

    now = 10_000;
    expect(await cache.get('key')).toBeUndefined();
  });

  it('devolve undefined para chave inexistente', async () => {
    expect(await new MemoryCache().get('nada')).toBeUndefined();
  });
});
