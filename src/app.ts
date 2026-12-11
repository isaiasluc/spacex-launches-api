import express from 'express';
import { LaunchController } from './controllers/launch.controller';
import { NotFoundError } from './errors/app.error';
import { errorHandler } from './middlewares/error-handler';
import { healthRouter } from './routes/health.routes';
import { createLaunchesRouter } from './routes/launches.routes';
import type { LaunchService } from './services/launch.service';

export interface AppDependencies {
  launchService: LaunchService;
}

export function createApp({ launchService }: AppDependencies) {
  const app = express();

  app.disable('x-powered-by');
  app.use(express.json());

  app.use('/health', healthRouter);
  app.use('/launches', createLaunchesRouter(new LaunchController(launchService)));

  app.use(() => {
    throw new NotFoundError('Rota não encontrada');
  });
  app.use(errorHandler);

  return app;
}
