/**
 * Cron de sincronização com a LL2 (serviço separado no Railway, a cada SYNC_INTERVAL_MINUTES).
 * Mantém no Redis todas as páginas que a API serve, frescas antes de alguém pedir, para a API
 * quase não precisar chamar a LL2. Roda, grava e encerra. Ver docs/decisoes-sync-ll2.md.
 *
 *   npm run build && node dist/jobs/sync-launches.js
 */
import { env } from '../config/env';
import { createContainer } from '../container';
import { logger } from '../lib/logger';
import { runSync } from './launch-sync';
import { SyncLock } from './sync-lock';

const MINUTE_MS = 60_000;

async function main(): Promise<number> {
  const cronMaxRequests = env.LL2_MAX_REQUESTS_PER_HOUR - env.SYNC_RESERVED_FOR_API;
  if (cronMaxRequests < 1) {
    logger.error('SYNC_RESERVED_FOR_API não deixa nenhuma chamada para o cron');
    return 1;
  }

  const container = createContainer({
    maxRequestsPerHour: cronMaxRequests,
    ll2TimeoutMs: env.LL2_SYNC_TIMEOUT_MS,
  });
  const { redis } = container;

  try {
    // Sem Redis o cron não tem onde guardar as páginas para a API.
    if (!redis) {
      logger.error('REDIS_URL não definido: nada a sincronizar');
      return 1;
    }
    await redis
      .use((r) => r.ping())
      .catch((error: unknown) => {
        throw new Error('Redis indisponível', { cause: error });
      });

    const intervalMs = env.SYNC_INTERVAL_MINUTES * MINUTE_MS;
    // A trava expira antes da próxima execução, mesmo se este processo morrer sem liberá-la.
    const lock = new SyncLock(redis, Math.max(60, Math.floor((intervalMs - MINUTE_MS) / 1000)));
    const token = await lock.acquire();
    if (!token) {
      logger.warn('Outra sincronização ainda está rodando; pulando esta execução');
      return 0;
    }

    try {
      const startedAt = Date.now();
      const result = await runSync(container.launchService, {
        maxCalls: env.SYNC_MAX_CALLS_PER_RUN,
        // 1 min de folga: o horário em que o Railway dispara o cron varia um pouco.
        horizonMs: intervalMs - MINUTE_MS,
      });

      logger.info(
        {
          refreshed: result.refreshed.map(
            ({ type, page, reason }) => `${type}:${page} (${reason})`,
          ),
          failed: result.failed,
          calls: result.calls,
          stoppedBy: result.stoppedBy,
          durationMs: Date.now() - startedAt,
        },
        'Sincronização com a LL2 concluída',
      );
      return result.failed.length > 0 ? 1 : 0;
    } finally {
      await lock.release(token);
    }
  } catch (error) {
    logger.error({ err: error }, 'Sincronização com a LL2 falhou');
    return 1;
  } finally {
    await container.close();
  }
}

void main().then((code) => {
  // Garante o fim do processo: o Railway só considera o cron concluído quando ele sai.
  process.exit(code);
});
