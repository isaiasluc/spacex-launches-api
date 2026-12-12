import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { env } from './config/env';
import { LaunchController } from './controllers/launch.controller';
import { NotFoundError } from './errors/app.error';
import { errorHandler } from './middlewares/error-handler';
import { requestLogger } from './middlewares/request-logger';
import { healthRouter } from './routes/health.routes';
import { createDocsRouter } from './routes/docs.routes';
import { createLaunchesRouter } from './routes/launches.routes';
import type { LaunchService } from './services/launch.service';

export interface AppDependencies {
  launchService: LaunchService;
}

export function createApp({ launchService }: AppDependencies) {
  const app = express();

  app.disable('x-powered-by');
  // Documentação antes do helmet global: o Swagger UI precisa de uma CSP mais solta.
  app.use('/docs', createDocsRouter());
  // A API é consumida por um front em outra origem: libera o carregamento cross-origin.
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  app.use(cors({ origin: parseCorsOrigin(env.CORS_ORIGIN) }));
  app.use(requestLogger);

  app.use('/health', healthRouter);
  app.use('/launches', createLaunchesRouter(new LaunchController(launchService)));

  app.use(() => {
    throw new NotFoundError('Rota não encontrada');
  });
  app.use(errorHandler);

  return app;
}

function parseCorsOrigin(value: string): string | string[] {
  if (value === '*') return '*';
  return value.split(',').map((origin) => origin.trim());
}
