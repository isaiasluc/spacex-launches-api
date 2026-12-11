import { createApp } from './app';
import { MemoryCache } from './cache/memory.cache';
import { LaunchLibraryClient } from './clients/launch-library/launch-library.client';
import { env } from './config/env';
import { LaunchService } from './services/launch.service';

// Composição das dependências: o único lugar que conhece as implementações concretas.
const client = new LaunchLibraryClient({
  baseURL: env.LL2_BASE_URL,
  timeoutMs: env.LL2_TIMEOUT_MS,
});
const cache = new MemoryCache();
const launchService = new LaunchService(client, cache);

const app = createApp({ launchService });

const server = app.listen(env.PORT, () => {
  console.log(`API rodando em http://localhost:${env.PORT} (${env.NODE_ENV})`);
});

function shutdown(signal: string): void {
  console.log(`${signal} recebido, encerrando...`);
  server.close(() => process.exit(0));
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
