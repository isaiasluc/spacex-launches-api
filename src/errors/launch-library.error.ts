import type { ErrorCode } from './error-code';

/** Falha ao falar com a Launch Library 2 (rede, timeout, 5xx ou formato inesperado). */
export class LaunchLibraryError extends Error {
  readonly code: ErrorCode = 'UPSTREAM_ERROR';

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
  override readonly code: ErrorCode = 'UPSTREAM_RATE_LIMITED';

  constructor(
    public readonly retryAfterSeconds?: number,
    options?: ErrorOptions,
  ) {
    super('Limite de chamadas à Launch Library 2 atingido', 429, options);
    this.name = 'LaunchLibraryRateLimitError';
  }
}

/**
 * Já há chamadas demais à LL2 em andamento e a fila de espera está cheia.
 * Tratado como falta de chamadas disponíveis: o service serve o cache antigo; sem cache, 503.
 */
export class LaunchLibraryBusyError extends LaunchLibraryRateLimitError {
  constructor(retryAfterSeconds?: number, options?: ErrorOptions) {
    super(retryAfterSeconds, options);
    this.message = 'Chamadas demais à Launch Library 2 em andamento';
    this.name = 'LaunchLibraryBusyError';
  }
}
