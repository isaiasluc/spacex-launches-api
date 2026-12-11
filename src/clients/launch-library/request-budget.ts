const ONE_HOUR_MS = 60 * 60 * 1000;

/**
 * Orçamento de chamadas à LL2 em janela deslizante de 1 hora.
 * Melhor recusar localmente (e servir cache) do que tomar 429 da API.
 * Vive em memória: vale por instância, o que basta para um único servidor.
 */
export class RequestBudget {
  private timestamps: number[] = [];
  private blockedUntil = 0;

  constructor(
    private readonly maxRequests: number,
    private readonly windowMs = ONE_HOUR_MS,
    private readonly now: () => number = Date.now,
  ) {}

  tryConsume(): boolean {
    const now = this.now();
    this.timestamps = this.timestamps.filter((t) => t > now - this.windowMs);

    if (now < this.blockedUntil || this.timestamps.length >= this.maxRequests) return false;

    this.timestamps.push(now);
    return true;
  }

  /** Chamado quando a LL2 responde 429: para de chamar até o tempo indicado. */
  blockFor(seconds: number): void {
    this.blockedUntil = Math.max(this.blockedUntil, this.now() + seconds * 1000);
  }

  retryAfterSeconds(): number {
    const now = this.now();
    const oldest = this.timestamps[0];
    const windowFreesAt = oldest !== undefined ? oldest + this.windowMs : now;
    return Math.max(1, Math.ceil((Math.max(this.blockedUntil, windowFreesAt) - now) / 1000));
  }
}
