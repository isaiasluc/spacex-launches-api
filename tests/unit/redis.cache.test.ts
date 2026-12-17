import type { Redis } from 'ioredis';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RedisCache } from '../../src/cache/redis.cache';
import { RedisConnection } from '../../src/cache/redis-connection';

const IDLE_MS = 1000;
const CONNECT_WAIT_MS = 100;

/** Imita o que o RedisCache usa do ioredis: status, connect/quit/disconnect, get/set. */
class FakeRedis {
  status = 'wait';
  readonly store = new Map<string, string>();

  connect = vi.fn(() => {
    this.status = 'ready';
    return Promise.resolve();
  });

  quit = vi.fn(() => {
    this.status = 'end';
    return Promise.resolve('OK');
  });

  disconnect = vi.fn(() => {
    this.status = 'end';
  });

  get = vi.fn((key: string) => {
    if (this.status !== 'ready') return Promise.reject(new Error('Connection is closed.'));
    return Promise.resolve(this.store.get(key) ?? null);
  });

  set = vi.fn((key: string, value: string) => {
    if (this.status !== 'ready') return Promise.reject(new Error('Connection is closed.'));
    this.store.set(key, value);
    return Promise.resolve('OK');
  });
}

function setup(): { fake: FakeRedis; cache: RedisCache; connection: RedisConnection } {
  const fake = new FakeRedis();
  const connection = new RedisConnection(fake as unknown as Redis, {
    idleTimeoutMs: IDLE_MS,
    connectWaitMs: CONNECT_WAIT_MS,
  });
  return { fake, cache: new RedisCache(connection), connection };
}

describe('RedisCache e RedisConnection', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('conecta no primeiro uso e guarda/lê o valor como JSON', async () => {
    const { fake, cache } = setup();

    await cache.set('key', { a: 1 }, 60);

    expect(fake.connect).toHaveBeenCalledTimes(1);
    expect(fake.store.get('key')).toBe('{"a":1}');
    expect(await cache.get('key')).toEqual({ a: 1 });
    expect(await cache.get('outra')).toBeUndefined();
    expect(fake.connect).toHaveBeenCalledTimes(1);
  });

  it('abre uma única conexão para chamadas simultâneas', async () => {
    const { fake, cache } = setup();

    await Promise.all([cache.get('a'), cache.get('b'), cache.set('c', 1, 60)]);

    expect(fake.connect).toHaveBeenCalledTimes(1);
  });

  it('fecha a conexão depois do tempo ocioso', async () => {
    const { fake, cache } = setup();
    await cache.get('key');

    await vi.advanceTimersByTimeAsync(IDLE_MS - 1);
    expect(fake.quit).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    expect(fake.quit).toHaveBeenCalledTimes(1);
    expect(fake.status).toBe('end');
  });

  it('cada uso reinicia a contagem de ociosidade', async () => {
    const { fake, cache } = setup();
    await cache.get('key');

    await vi.advanceTimersByTimeAsync(IDLE_MS - 1);
    await cache.get('key');
    await vi.advanceTimersByTimeAsync(IDLE_MS - 1);
    expect(fake.quit).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    expect(fake.quit).toHaveBeenCalledTimes(1);
  });

  it('reconecta depois de fechar por ociosidade, sem perder a leitura', async () => {
    const { fake, cache } = setup();
    await cache.set('key', 'valor', 60);
    await vi.advanceTimersByTimeAsync(IDLE_MS);
    expect(fake.status).toBe('end');

    expect(await cache.get('key')).toBe('valor');
    expect(fake.connect).toHaveBeenCalledTimes(2);
  });

  it('desiste de esperar a conexão depois de connectWaitMs e deixa o comando falhar', async () => {
    const { fake, cache } = setup();
    // Redis fora: a conexão nunca completa.
    fake.connect.mockImplementation(() => {
      fake.status = 'connecting';
      return new Promise<void>(() => undefined);
    });

    const result = expect(cache.get('key')).rejects.toThrow('Connection is closed.');
    await vi.advanceTimersByTimeAsync(CONNECT_WAIT_MS);
    await result;
  });

  it('com o Redis fora, para as tentativas de reconexão quando fica ocioso', async () => {
    const { fake, cache } = setup();
    fake.connect.mockImplementation(() => {
      fake.status = 'reconnecting';
      return Promise.reject(new Error('ECONNREFUSED'));
    });

    await expect(cache.get('key')).rejects.toThrow();
    await vi.advanceTimersByTimeAsync(IDLE_MS);

    expect(fake.quit).not.toHaveBeenCalled();
    expect(fake.disconnect).toHaveBeenCalledTimes(1);
  });

  it('close() encerra a conexão e cancela o fechamento agendado', async () => {
    const { fake, cache, connection } = setup();
    await cache.get('key');

    await connection.close();
    await vi.advanceTimersByTimeAsync(IDLE_MS);

    expect(fake.quit).toHaveBeenCalledTimes(1);
  });

  it('close() não faz nada se a conexão nunca foi aberta', async () => {
    const { fake, connection } = setup();

    await connection.close();

    expect(fake.quit).not.toHaveBeenCalled();
    expect(fake.disconnect).not.toHaveBeenCalled();
  });
});
