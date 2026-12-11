/**
 * Contrato de cache usado pelo service.
 * A implementação em memória é a desta etapa; o Redis entra na etapa 4 com o mesmo contrato.
 */
export interface CacheProvider {
  get<T>(key: string): Promise<T | undefined>;
  set<T>(key: string, value: T, ttlSeconds: number): Promise<void>;
}
