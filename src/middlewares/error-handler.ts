import type { ErrorRequestHandler } from 'express';
import { ZodError, z } from 'zod';
import { AppError } from '../errors/app.error';
import { LaunchLibraryError, LaunchLibraryRateLimitError } from '../errors/launch-library.error';

/**
 * Converte erros em respostas JSON no formato { error: { message, requestId, details? } }.
 * O Express 5 já encaminha para cá os erros lançados em handlers async.
 * Erros inesperados não vazam detalhes para o cliente: ficam só no log.
 */
export const errorHandler: ErrorRequestHandler = (error, req, res, _next) => {
  const requestId = String(req.id);

  if (error instanceof ZodError) {
    res.status(400).json({
      error: { message: 'Parâmetros inválidos', requestId, details: z.flattenError(error) },
    });
    return;
  }

  if (error instanceof AppError) {
    res.status(error.statusCode).json({ error: { message: error.message, requestId } });
    return;
  }

  if (error instanceof LaunchLibraryRateLimitError) {
    if (error.retryAfterSeconds) res.setHeader('Retry-After', String(error.retryAfterSeconds));
    res.status(503).json({
      error: { message: 'Serviço de lançamentos temporariamente indisponível', requestId },
    });
    return;
  }

  // O pino-http loga a requisição com status 5xx; aqui registramos o erro completo.
  req.log.error({ err: error }, 'Erro ao processar requisição');

  if (error instanceof LaunchLibraryError) {
    res.status(502).json({
      error: { message: 'Falha ao consultar o serviço de lançamentos', requestId },
    });
    return;
  }

  res.status(500).json({ error: { message: 'Erro interno', requestId } });
};
