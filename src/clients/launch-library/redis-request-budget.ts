import { randomUUID } from 'node:crypto';
import type { RedisConnection } from '../../cache/redis-connection';
import { ONE_HOUR_MS, type RequestBudget, retryAfterSeconds } from './request-budget';

/** Horário de cada chamada à LL2 na última hora (sorted set: score = horário em ms). */
export const CALLS_KEY = 'll2:budget:calls';
/** Até quando a LL2 mandou esperar depois de um 429 (horário em ms). */
export const BLOCKED_UNTIL_KEY = 'll2:budget:blocked-until';

/**
 * Confere o bloqueio, limpa as chamadas fora da janela, conta e reserva, tudo de uma vez.
 * Num script Lua o Redis roda os comandos sem intercalar outro cliente: a API e o cron
 * nunca reservam a mesma vaga.
 */
const TRY_CONSUME_SCRIPT = `
local now = tonumber(ARGV[1])
local window = tonumber(ARGV[2])
local max = tonumber(ARGV[3])
local blocked = tonumber(redis.call('GET', KEYS[2]) or '0')
if now < blocked then return 0 end
redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', now - window)
if redis.call('ZCARD', KEYS[1]) >= max then return 0 end
redis.call('ZADD', KEYS[1], now, ARGV[4])
redis.call('PEXPIRE', KEYS[1], window)
return 1
`;

/** Só estende o bloqueio: um 429 com Retry-After menor não encurta um bloqueio maior. */
const BLOCK_SCRIPT = `
local untilMs = tonumber(ARGV[1])
local current = tonumber(redis.call('GET', KEYS[1]) or '0')
if untilMs > current then redis.call('SET', KEYS[1], untilMs, 'PX', ARGV[2]) end
return 1
`;

export interface RedisRequestBudgetOptions {
  /**
   * Quantas chamadas este processo pode ver na janela, somando as de todos os processos.
   * A API usa o teto inteiro (14); o cron usa um teto menor (14 - reserva), então para antes e
   * deixa a diferença para a API.
   */
  maxRequests: number;
  windowMs?: number;
  now?: () => number;
}

/**
 * Orçamento compartilhado no Redis: a API e o cron de sincronização gastam o mesmo limite da LL2,
 * então contam as chamadas no mesmo lugar. Se o Redis falhar, o FallbackRequestBudget assume.
 */
export class RedisRequestBudget implements RequestBudget {
  private readonly maxRequests: number;
  private readonly windowMs: number;
  private readonly now: () => number;

  constructor(
    private readonly connection: RedisConnection,
    { maxRequests, windowMs = ONE_HOUR_MS, now = Date.now }: RedisRequestBudgetOptions,
  ) {
    this.maxRequests = maxRequests;
    this.windowMs = windowMs;
    this.now = now;
  }

  async tryConsume(): Promise<boolean> {
    const result = await this.connection.use((redis) =>
      redis.eval(
        TRY_CONSUME_SCRIPT,
        2,
        CALLS_KEY,
        BLOCKED_UNTIL_KEY,
        this.now(),
        this.windowMs,
        this.maxRequests,
        // Membro único: duas chamadas no mesmo milissegundo não podem virar uma só.
        `${this.now()}:${randomUUID()}`,
      ),
    );
    return result === 1;
  }

  async blockFor(seconds: number): Promise<void> {
    const ms = seconds * 1000;
    await this.connection.use((redis) =>
      redis.eval(BLOCK_SCRIPT, 1, BLOCKED_UNTIL_KEY, this.now() + ms, ms),
    );
  }

  async retryAfterSeconds(): Promise<number> {
    const now = this.now();
    const [blocked, oldest] = await this.connection.use((redis) =>
      Promise.all([
        redis.get(BLOCKED_UNTIL_KEY),
        // A chamada mais antiga ainda dentro da janela.
        redis.zrangebyscore(
          CALLS_KEY,
          now - this.windowMs + 1,
          '+inf',
          'WITHSCORES',
          'LIMIT',
          0,
          1,
        ),
      ]),
    );
    const oldestCall = oldest[1] !== undefined ? Number(oldest[1]) : undefined;
    return retryAfterSeconds(now, Number(blocked ?? 0), oldestCall, this.windowMs);
  }
}
