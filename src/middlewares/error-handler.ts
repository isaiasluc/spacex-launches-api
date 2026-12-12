import type { ErrorRequestHandler } from 'express';
import { ZodError, z } from 'zod';
import { AppError } from '../errors/app.error';
import type { ErrorCode } from '../errors/error-code';
import { LaunchLibraryError, LaunchLibraryRateLimitError } from '../errors/launch-library.error';

/**
 * Converte erros em respostas JSON no formato { error: { code, message, requestId, details? } }.
 * O Express 5 já encaminha para cá os erros lançados em handlers async.
 * Erros inesperados não vazam detalhes para o cliente: ficam só no log.
 */
export const errorHandler: ErrorRequestHandler = (error, req, res, _next) => {
  const requestId = String(req.id);
  const send = (status: number, code: ErrorCode, message: string, details?: unknown) => {
    res.status(status).json({
      error: { code, message, requestId, ...(details === undefined ? {} : { details }) },
    });
  };

  if (error instanceof ZodError) {
    send(400, 'VALIDATION_ERROR', 'Parâmetros inválidos', z.flattenError(error));
    return;
  }

  if (error instanceof AppError) {
    send(error.statusCode, error.code, error.message);
    return;
  }

  if (error instanceof LaunchLibraryRateLimitError) {
    if (error.retryAfterSeconds) res.setHeader('Retry-After', String(error.retryAfterSeconds));
    send(503, error.code, 'Serviço de lançamentos temporariamente indisponível');
    return;
  }

  // O pino-http loga a requisição com status 5xx; aqui registramos o erro completo.
  req.log.error({ err: error }, 'Erro ao processar requisição');

  if (error instanceof LaunchLibraryError) {
    send(502, error.code, 'Falha ao consultar o serviço de lançamentos');
    return;
  }

  send(500, 'INTERNAL_ERROR', 'Erro interno');
};
