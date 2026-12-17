import { createApp } from './app';
import { env } from './config/env';
import { createContainer } from './container';
import { logger } from './lib/logger';

const container = createContainer({
  maxRequestsPerHour: env.LL2_MAX_REQUESTS_PER_HOUR,
  ll2TimeoutMs: env.LL2_TIMEOUT_MS,
});

const app = createApp({ launchService: container.launchService });

const server = app.listen(env.PORT, () => {
  logger.info(
    `API rodando em http://localhost:${env.PORT} (${env.NODE_ENV}, cache: ${container.redis ? 'redis + memória' : 'memória'})`,
  );
});

function shutdown(signal: string): void {
  logger.info(`${signal} recebido, encerrando...`);
  server.close(() => {
    void container.close().finally(() => process.exit(0));
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
