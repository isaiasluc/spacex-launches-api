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

/** 429: estouramos o limite de 15 req/h. O service usa isso para servir cache antigo. */
export class LaunchLibraryRateLimitError extends LaunchLibraryError {
  constructor(
    public readonly retryAfterSeconds?: number,
    options?: ErrorOptions,
  ) {
    super('Rate limit da Launch Library 2 atingido', 429, options);
    this.name = 'LaunchLibraryRateLimitError';
  }
}
