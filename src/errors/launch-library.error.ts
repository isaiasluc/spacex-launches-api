/** Falha ao falar com a Launch Library 2 (rede, timeout, 5xx ou formato inesperado). */
export class LaunchLibraryError extends Error {
  constructor(
    message: string,
    public readonly status?: number,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'LaunchLibraryError';
  }
}

/**
 * Sem chamadas disponíveis: a LL2 respondeu 429 ou o nosso orçamento local acabou.
 * O service segue servindo o cache antigo; sem cache, vira 503 com Retry-After.
 */
export class LaunchLibraryRateLimitError extends LaunchLibraryError {
  constructor(
    public readonly retryAfterSeconds?: number,
    options?: ErrorOptions,
  ) {
    super('Limite de chamadas à Launch Library 2 atingido', 429, options);
    this.name = 'LaunchLibraryRateLimitError';
  }
}
