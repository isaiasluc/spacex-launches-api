import { Redis } from 'ioredis';
import { logger } from '../lib/logger';

export interface RedisConnectionOptions {
  /** Fecha a conexão depois desse tempo sem uso. */
  idleTimeoutMs?: number;
  /** Quanto um comando espera a reconexão antes de desistir e deixar o chamador usar o plano B. */
  connectWaitMs?: number;
}

const DEFAULT_IDLE_TIMEOUT_MS = 2 * 60 * 1000;
const DEFAULT_CONNECT_WAIT_MS = 1000;

/**
 * Conexão com o Redis compartilhada pelo cache e pelo orçamento de chamadas à LL2.
 * Conecta sob demanda e fecha quando fica ociosa.
 *
 * Com a conexão aberta, o TCP keepalive manda um pacote ao Redis a cada 30 s, e o Railway só
 * hiberna a API (App Sleeping) depois de ~10 min sem tráfego de saída. Fechando a conexão ociosa,
 * a API consegue dormir; no próximo uso ela reconecta antes de mandar o comando.
 */
export class RedisConnection {
  private readonly idleTimeoutMs: number;
  private readonly connectWaitMs: number;
  private connecting: Promise<void> | undefined;
  private idleTimer: NodeJS.Timeout | undefined;

  constructor(
    private readonly redis: Redis,
    options: RedisConnectionOptions = {},
  ) {
    this.idleTimeoutMs = options.idleTimeoutMs ?? DEFAULT_IDLE_TIMEOUT_MS;
    this.connectWaitMs = options.connectWaitMs ?? DEFAULT_CONNECT_WAIT_MS;
  }

  /** Garante a conexão, roda os comandos e reinicia a contagem de ociosidade. */
  async use<T>(commands: (redis: Redis) => Promise<T>): Promise<T> {
    await this.ensureConnected();
    try {
      return await commands(this.redis);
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
   * hora e cairia no plano B em memória (vazio depois de a API acordar), gastando uma chamada à LL2.
   * Se o Redis não responder em connectWaitMs, segue mesmo assim: o comando falha e o plano B
   * (FallbackCache, FallbackRequestBudget) assume.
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
 * (sem fila offline) e o plano B em memória assume. O ioredis segue tentando reconectar sozinho.
 * lazyConnect: a conexão só abre no primeiro uso; o RedisConnection abre e fecha conforme o uso.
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
      logger.warn(`Redis indisponível, usando cache e orçamento em memória: ${reason}`);
    }
    state = 'down';
  });

  return redis;
}
