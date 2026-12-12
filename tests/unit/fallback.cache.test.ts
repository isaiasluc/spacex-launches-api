import { describe, expect, it, vi } from 'vitest';
import type { CacheProvider } from '../../src/cache/cache-provider';
import { FallbackCache } from '../../src/cache/fallback.cache';
import { MemoryCache } from '../../src/cache/memory.cache';

function brokenCache(): CacheProvider {
  return {
    get: vi.fn().mockRejectedValue(new Error('Redis fora')),
    set: vi.fn().mockRejectedValue(new Error('Redis fora')),
  };
}

describe('FallbackCache', () => {
  it('lê do principal quando ele está disponível', async () => {
    const primary = new MemoryCache();
    await primary.set('key', 'do-redis', 60);

    expect(await new FallbackCache(primary, new MemoryCache()).get('key')).toBe('do-redis');
  });

  it('escreve nos dois caches', async () => {
    const primary = new MemoryCache();
    const fallback = new MemoryCache();

    await new FallbackCache(primary, fallback).set('key', 'valor', 60);

    expect(await primary.get('key')).toBe('valor');
    expect(await fallback.get('key')).toBe('valor');
  });

  it('copia para a memória o que leu do principal', async () => {
    const primary = new MemoryCache();
    const fallback = new MemoryCache();
    await primary.set('key', 'valor', 60);

    await new FallbackCache(primary, fallback).get('key');

    expect(await fallback.get('key')).toBe('valor');
  });

  it('usa a memória quando o principal falha, sem lançar erro', async () => {
    const fallback = new MemoryCache();
    const cache = new FallbackCache(brokenCache(), fallback);

    await expect(cache.set('key', 'valor', 60)).resolves.toBeUndefined();
    expect(await cache.get('key')).toBe('valor');
  });
});
