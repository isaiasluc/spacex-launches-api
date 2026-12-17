import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3333),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  /** Origens liberadas no CORS, separadas por vírgula. "*" libera todas (API pública só de leitura). */
  CORS_ORIGIN: z.string().default('*'),
  LL2_BASE_URL: z.url().default('https://ll.thespacedevs.com/2.3.0'),
  LL2_TIMEOUT_MS: z.coerce.number().int().positive().default(15_000),
  /** Teto local de chamadas à LL2 por hora (o limite real é 15; deixamos folga). */
  LL2_MAX_REQUESTS_PER_HOUR: z.coerce.number().int().positive().default(14),
  /** Chamadas simultâneas à LL2 por processo. Em paralelo, as páginas detailed ficam lentas. */
  LL2_MAX_CONCURRENCY: z.coerce.number().int().positive().default(2),
  /** Chamadas que podem esperar na fila; além disso, a requisição é recusada na hora (503). */
  LL2_MAX_QUEUED: z.coerce.number().int().nonnegative().default(4),
  /** Cron de sincronização: timeout maior, porque ninguém está esperando a resposta. */
  LL2_SYNC_TIMEOUT_MS: z.coerce.number().int().positive().default(30_000),
  /** Cron: teto de chamadas à LL2 por execução, contando as novas tentativas. */
  SYNC_MAX_CALLS_PER_RUN: z.coerce.number().int().positive().default(4),
  /** Cron: chamadas por hora que ele deixa para a API (ele para em LL2_MAX_REQUESTS_PER_HOUR - isto). */
  SYNC_RESERVED_FOR_API: z.coerce.number().int().nonnegative().default(4),
  /** Cron: intervalo entre execuções. Precisa bater com o agendamento do serviço no Railway. */
  SYNC_INTERVAL_MINUTES: z.coerce.number().int().positive().default(15),
  /** Opcional: sem REDIS_URL a API usa só o cache em memória. */
  REDIS_URL: z.string().optional(),
});

export type Env = z.infer<typeof envSchema>;

function loadEnv(): Env {
  const parsed = envSchema.safeParse(process.env);

  if (!parsed.success) {
    console.error(`Variáveis de ambiente inválidas:\n${z.prettifyError(parsed.error)}`);
    process.exit(1);
  }

  return parsed.data;
}

export const env = loadEnv();
