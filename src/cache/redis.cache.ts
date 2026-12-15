import { Redis } from 'ioredis';
import { logger } from '../lib/logger';
import type { CacheProvider } from './cache-provider';

export interface RedisCacheOptions {
  /** Fecha a conexão depois desse tempo sem uso do cache. */
  idleTimeoutMs?: number;
  /** Quanto uma requisição espera a reconexão antes de desistir e deixar o FallbackCache assumir. */
  connectWaitMs?: number;
}

const DEFAULT_IDLE_TIMEOUT_MS = 2 * 60 * 1000;
const DEFAULT_CONNECT_WAIT_MS = 1000;

/**
 * Conecta sob demanda e fecha a conexão quando o cache fica ocioso.
 *
 * Com a conexão aberta, o TCP keepalive manda um pacote ao Redis a cada 30 s, e o Railway só
 * hiberna a API (App Sleeping) depois de ~10 min sem tráfego de saída. Fechando a conexão ociosa,
 * a API consegue dormir; na próxima requisição ela reconecta antes de ler ou gravar.
 */
export class RedisCache implements CacheProvider {
  private readonly idleTimeoutMs: number;
  private readonly connectWaitMs: number;
  private connecting: Promise<void> | undefined;
  private idleTimer: NodeJS.Timeout | undefined;

  constructor(
    private readonly redis: Redis,
    options: RedisCacheOptions = {},
  ) {
    this.idleTimeoutMs = options.idleTimeoutMs ?? DEFAULT_IDLE_TIMEOUT_MS;
    this.connectWaitMs = options.connectWaitMs ?? DEFAULT_CONNECT_WAIT_MS;
  }

  async get<T>(key: string): Promise<T | undefined> {
    await this.ensureConnected();
    try {
      const raw = await this.redis.get(key);
      return raw === null ? undefined : (JSON.parse(raw) as T);
    } finally {
      this.scheduleIdleClose();
    }
  }

  async set<T>(key: string, value: T, ttlSeconds: number): Promise<void> {
    await this.ensureConnected();
    try {
      await this.redis.set(key, JSON.stringify(value), 'EX', ttlSeconds);
    } finally {
      this.scheduleIdleClose();
    }
  }

  /** Encerra a conexão (usado no shutdown). */
  async close(): Promise<void> {
    clearTimeout(this.idleTimer);
    this.idleTimer = undefined;
    const { status } = this.redis;
    if (status === 'wait' || status === 'end') return;
    await this.redis.quit().catch(() => this.redis.disconnect());
  }

  /**
   * Abre a conexão se ela estiver fechada. Sem fila offline, um comando enviado sem conexão erra na
   * hora e cairia no cache em memória (vazio depois de a API acordar), gastando uma chamada à LL2.
   * Se o Redis não responder em connectWaitMs, segue mesmo assim: o comando falha e o FallbackCache
   * assume, como antes.
   */
  private async ensureConnected(): Promise<void> {
    const { status } = this.redis;
    if (status === 'wait' || status === 'end') {
      // O erro de conexão já é logado pelo listener de 'error' do cliente.
      this.connecting ??= this.redis
        .connect()
        .catch(() => undefined)
        .finally(() => {
          this.connecting = undefined;
        });
    }
    if (!this.connecting) return;

    let timer: NodeJS.Timeout | undefined;
    const giveUp = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, this.connectWaitMs);
    });
    try {
      await Promise.race([this.connecting, giveUp]);
    } finally {
      clearTimeout(timer);
    }
  }

  private scheduleIdleClose(): void {
    clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => {
      this.closeIdle();
    }, this.idleTimeoutMs);
    // O timer não segura o processo vivo (ex.: no shutdown).
    this.idleTimer.unref();
  }

  private closeIdle(): void {
    this.idleTimer = undefined;
    const { status } = this.redis;
    if (status === 'wait' || status === 'end') return;

    logger.debug('Conexão com o Redis fechada por ociosidade');
    if (status === 'ready') {
      this.redis.quit().catch(() => {
        this.redis.disconnect();
      });
    } else {
      // Conectando ou reconectando (Redis fora): para as tentativas, que também são tráfego de saída.
      this.redis.disconnect();
    }
  }
}

/**
 * Cliente configurado para falhar rápido: se o Redis cair, os comandos erram na hora
 * (sem fila offline) e o FallbackCache assume. O ioredis segue tentando reconectar sozinho.
 * lazyConnect: a conexão só abre no primeiro uso; o RedisCache abre e fecha conforme o uso.
 * family: 0 aceita endereço IPv4 e IPv6. O ioredis usa só IPv4 por padrão, e a rede privada do
 * Railway (redis.railway.internal) pode responder só em IPv6: sem isso a conexão falha com ENOTFOUND.
 */
export function createRedisClient(url: string): Redis {
  const redis = new Redis(url, {
    lazyConnect: true,
    maxRetriesPerRequest: 1,
    enableOfflineQueue: false,
    commandTimeout: 500,
    family: 0,
  });

  // Loga só a mudança de estado, para não encher o log a cada tentativa de reconexão.
  // Começa como 'unknown' para também avisar quando o servidor já sobe com o Redis fora.
  let state: 'unknown' | 'up' | 'down' = 'unknown';
  redis.on('ready', () => {
    state = 'up';
    logger.info('Redis conectado');
  });
  redis.on('error', (error: Error) => {
    if (state !== 'down') {
      const reason = error.message || (error as NodeJS.ErrnoException).code || error.name;
      logger.warn(`Redis indisponível, usando cache em memória: ${reason}`);
    }
    state = 'down';
  });

  return redis;
}
