export const ONE_HOUR_MS = 60 * 60 * 1000;

/**
 * Orçamento de chamadas à LL2 em janela deslizante de 1 hora.
 * Melhor recusar localmente (e servir cache) do que tomar 429 da API.
 */
export interface RequestBudget {
  /** Reserva uma chamada. false se o orçamento acabou ou se a LL2 mandou esperar (429). */
  tryConsume(): Promise<boolean>;
  /** Chamado quando a LL2 responde 429: para de chamar até o tempo indicado. */
  blockFor(seconds: number): Promise<void>;
  /** Em quantos segundos uma nova chamada deve ser liberada. */
  retryAfterSeconds(): Promise<number>;
}

/**
 * Orçamento em memória: vale só para o próprio processo.
 * É o plano B do RedisRequestBudget e o orçamento usado quando não há Redis (dev e testes).
 */
export class MemoryRequestBudget implements RequestBudget {
  private timestamps: number[] = [];
  private blockedUntil = 0;

  constructor(
    private readonly maxRequests: number,
    private readonly windowMs = ONE_HOUR_MS,
    private readonly now: () => number = Date.now,
  ) {}

  tryConsume(): Promise<boolean> {
    const now = this.now();
    this.timestamps = this.timestamps.filter((t) => t > now - this.windowMs);

    if (now < this.blockedUntil || this.timestamps.length >= this.maxRequests) {
      return Promise.resolve(false);
    }

    this.timestamps.push(now);
    return Promise.resolve(true);
  }

  blockFor(seconds: number): Promise<void> {
    this.blockedUntil = Math.max(this.blockedUntil, this.now() + seconds * 1000);
    return Promise.resolve();
  }

  retryAfterSeconds(): Promise<number> {
    return Promise.resolve(
      retryAfterSeconds(this.now(), this.blockedUntil, this.timestamps[0], this.windowMs),
    );
  }
}

/** Segundos até o fim do bloqueio por 429 ou até a chamada mais antiga sair da janela (mínimo 1). */
export function retryAfterSeconds(
  now: number,
  blockedUntil: number,
  oldestCall: number | undefined,
  windowMs: number,
): number {
  const windowFreesAt = oldestCall !== undefined ? oldestCall + windowMs : now;
  return Math.max(1, Math.ceil((Math.max(blockedUntil, windowFreesAt) - now) / 1000));
}
