import type { RequestBudget } from './request-budget';

/**
 * Usa o orçamento principal (Redis, compartilhado) e cai para o secundário (memória, só deste
 * processo) se ele falhar. Com o Redis fora, cada processo volta a contar só as próprias chamadas.
 * Um 429 bloqueia os dois, para o bloqueio valer mesmo se o Redis cair logo depois.
 */
export class FallbackRequestBudget implements RequestBudget {
  constructor(
    private readonly primary: RequestBudget,
    private readonly fallback: RequestBudget,
  ) {}

  async tryConsume(): Promise<boolean> {
    try {
      return await this.primary.tryConsume();
    } catch {
      // Redis fora: o aviso já é logado pelo cliente do Redis.
      return this.fallback.tryConsume();
    }
  }

  async blockFor(seconds: number): Promise<void> {
    await this.fallback.blockFor(seconds);
    try {
      await this.primary.blockFor(seconds);
    } catch {
      // Idem: a memória já ficou com o bloqueio.
    }
  }

  async retryAfterSeconds(): Promise<number> {
    try {
      return await this.primary.retryAfterSeconds();
    } catch {
      return this.fallback.retryAfterSeconds();
    }
  }
}
