import type { ErrorCode } from './error-code';

/** Erro com status HTTP e código conhecidos. O error handler devolve a mensagem para o cliente. */
export class AppError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: ErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

/** Lançamento (ou outro recurso) que não existe. */
export class NotFoundError extends AppError {
  constructor(message = 'Recurso não encontrado') {
    super(404, 'NOT_FOUND', message);
    this.name = 'NotFoundError';
  }
}

/** Rota que não existe na API. Separada de NotFoundError para o cliente distinguir de um id inexistente. */
export class RouteNotFoundError extends AppError {
  constructor(message = 'Rota não encontrada') {
    super(404, 'ROUTE_NOT_FOUND', message);
    this.name = 'RouteNotFoundError';
  }
}
