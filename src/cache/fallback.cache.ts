import type { CacheProvider } from './cache-provider';

/** Por quanto tempo a memória guarda a cópia de um valor lido do Redis. */
const MEMORY_COPY_TTL_SECONDS = 60 * 60;

/**
 * Usa o cache principal (Redis) e cai para o secundário (memória) se ele falhar.
 * - Toda escrita vai para os dois.
 * - Toda leitura que vem do Redis é copiada para a memória. Assim, se o servidor reiniciou
 *   (memória vazia, dados só no Redis) e depois o Redis cair, a memória já tem o que foi lido.
 */
export class FallbackCache implements CacheProvider {
  constructor(
    private readonly primary: CacheProvider,
    private readonly fallback: CacheProvider,
  ) {}

  async get<T>(key: string): Promise<T | undefined> {
    try {
      const value = await this.primary.get<T>(key);
      if (value !== undefined) {
        await this.fallback.set(key, value, MEMORY_COPY_TTL_SECONDS);
        return value;
      }
    } catch {
      // Redis fora: segue para a memória. O aviso já é logado pelo cliente do Redis.
    }
    return this.fallback.get<T>(key);
  }

  async set<T>(key: string, value: T, ttlSeconds: number): Promise<void> {
    await this.fallback.set(key, value, ttlSeconds);
    try {
      await this.primary.set(key, value, ttlSeconds);
    } catch {
      // Idem: a memória já ficou com o valor.
    }
  }
}
