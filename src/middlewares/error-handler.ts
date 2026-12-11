import type { ErrorRequestHandler } from 'express';
import { ZodError, z } from 'zod';
import { AppError } from '../errors/app.error';
import { LaunchLibraryError, LaunchLibraryRateLimitError } from '../errors/launch-library.error';

/**
 * Converte erros conhecidos em respostas JSON. Versão mínima: logs estruturados entram na etapa 5.
 * Express 5 já encaminha para cá os erros lançados em handlers async.
 */
export const errorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
  if (error instanceof ZodError) {
    res
      .status(400)
      .json({ error: { message: 'Parâmetros inválidos', details: z.flattenError(error) } });
    return;
  }

  if (error instanceof AppError) {
    res.status(error.statusCode).json({ error: { message: error.message } });
    return;
  }

  if (error instanceof LaunchLibraryRateLimitError) {
    if (error.retryAfterSeconds) res.setHeader('Retry-After', String(error.retryAfterSeconds));
    res
      .status(503)
      .json({ error: { message: 'Serviço de lançamentos temporariamente indisponível' } });
    return;
  }

  if (error instanceof LaunchLibraryError) {
    console.error(error);
    res.status(502).json({ error: { message: 'Falha ao consultar o serviço de lançamentos' } });
    return;
  }

  console.error(error);
  res.status(500).json({ error: { message: 'Erro interno' } });
};
