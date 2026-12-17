import axios, { type AxiosInstance } from 'axios';
import {
  LaunchLibraryBusyError,
  LaunchLibraryError,
  LaunchLibraryRateLimitError,
} from '../../errors/launch-library.error';
import { type ConcurrencyLimiter, QueueFullError } from '../../lib/concurrency-limiter';
import { type LL2Launch, ll2LaunchSchema, ll2PaginatedSchema } from './ll2.schemas';
import { logger } from '../../lib/logger';
import type { RequestBudget } from './request-budget';

/** id da SpaceX na LL2. Filtrar por id é mais estável que por nome. */
export const SPACEX_LSP_ID = 121;

/** Se a LL2 mandar 429 sem Retry-After, esperamos esse tempo antes de tentar de novo. */
const DEFAULT_BLOCK_SECONDS = 15 * 60;
/** Com a fila cheia, sugerimos tentar de novo depois desse tempo (uma página leva ~5 s na LL2). */
const BUSY_RETRY_AFTER_SECONDS = 5;

export interface LaunchLibraryClientOptions {
  baseURL: string;
  timeoutMs: number;
  budget: RequestBudget;
  /** Limita as chamadas simultâneas à LL2 (páginas detailed são pesadas e ficam lentas em paralelo). */
  limiter: ConcurrencyLimiter;
}

export interface PageParams {
  limit: number;
  offset: number;
}

export interface LL2Page {
  /** Total de lançamentos na LL2 para essa lista (campo count). */
  total: number;
  launches: LL2Launch[];
}

export class LaunchLibraryClient {
  private readonly http: AxiosInstance;
  private readonly budget: RequestBudget;
  private readonly limiter: ConcurrencyLimiter;

  constructor({ baseURL, timeoutMs, budget, limiter }: LaunchLibraryClientOptions) {
    this.budget = budget;
    this.limiter = limiter;
    this.http = axios.create({
      baseURL,
      timeout: timeoutMs,
      headers: { Accept: 'application/json' },
    });
  }

  getUpcoming(page: PageParams): Promise<LL2Page> {
    // Sem hide_recent_previous, a LL2 mantém em "upcoming" os lançamentos das últimas 24 h
    // (inclusive os já concluídos), e o "próximo lançamento" apareceria com data no passado.
    return this.fetchLaunches('/launches/upcoming/', page, { hide_recent_previous: 'true' });
  }

  getPast(page: PageParams): Promise<LL2Page> {
    return this.fetchLaunches('/launches/previous/', page);
  }

  /** Detalhe de um lançamento da SpaceX. Retorna null se não existir ou não for da SpaceX. */
  async getById(id: string): Promise<LL2Launch | null> {
    let data: unknown;

    try {
      data = await this.request(`/launches/${encodeURIComponent(id)}/`, { mode: 'detailed' });
    } catch (error) {
      if (error instanceof LaunchLibraryError && error.status === 404) return null;
      throw error;
    }

    const parsed = ll2LaunchSchema.safeParse(data);
    if (!parsed.success) {
      throw new LaunchLibraryError(
        'Resposta da Launch Library 2 em formato inesperado',
        undefined,
        {
          cause: parsed.error,
        },
      );
    }

    return parsed.data.launch_service_provider?.id === SPACEX_LSP_ID ? parsed.data : null;
  }

  private async fetchLaunches(
    path: string,
    { limit, offset }: PageParams,
    extraParams: Record<string, string> = {},
  ): Promise<LL2Page> {
    const data = await this.request(path, {
      lsp__id: SPACEX_LSP_ID,
      limit,
      offset,
      mode: 'detailed',
      ...extraParams,
    });

    const page = ll2PaginatedSchema.safeParse(data);
    if (!page.success) {
      throw new LaunchLibraryError(
        'Resposta da Launch Library 2 em formato inesperado',
        undefined,
        {
          cause: page.error,
        },
      );
    }

    // Um item com formato inesperado não derruba a lista inteira: é descartado com aviso.
    const launches: LL2Launch[] = [];
    for (const item of page.data.results) {
      const parsed = ll2LaunchSchema.safeParse(item);
      if (parsed.success) {
        launches.push(parsed.data);
      } else {
        logger.warn({ issues: parsed.error.issues }, 'Lançamento ignorado por formato inválido');
      }
    }

    return { total: page.data.count, launches };
  }

  /**
   * Único ponto que fala com a LL2: passa pela fila de chamadas simultâneas e pelo orçamento,
   * e traduz os erros. O orçamento só é consumido quando a chamada sai da fila e vai de fato à LL2.
   */
  private async request(path: string, params: Record<string, string | number>): Promise<unknown> {
    try {
      return await this.limiter.run(() => this.send(path, params));
    } catch (error) {
      if (error instanceof QueueFullError) {
        throw new LaunchLibraryBusyError(BUSY_RETRY_AFTER_SECONDS, { cause: error });
      }
      throw error;
    }
  }

  private async send(path: string, params: Record<string, string | number>): Promise<unknown> {
    if (!(await this.budget.tryConsume())) {
      throw new LaunchLibraryRateLimitError(await this.budget.retryAfterSeconds());
    }

    try {
      const response = await this.http.get<unknown>(path, { params });
      return response.data;
    } catch (error) {
      const mapped = toLaunchLibraryError(error);
      if (mapped instanceof LaunchLibraryRateLimitError) {
        await this.budget.blockFor(mapped.retryAfterSeconds ?? DEFAULT_BLOCK_SECONDS);
      }
      throw mapped;
    }
  }
}

function toLaunchLibraryError(error: unknown): LaunchLibraryError {
  if (!axios.isAxiosError(error)) {
    return new LaunchLibraryError('Erro inesperado ao chamar a Launch Library 2', undefined, {
      cause: error,
    });
  }

  const status = error.response?.status;

  if (status === 429) {
    const retryAfter = Number(error.response?.headers['retry-after']);
    return new LaunchLibraryRateLimitError(Number.isFinite(retryAfter) ? retryAfter : undefined, {
      cause: error,
    });
  }

  if (error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT') {
    return new LaunchLibraryError('Timeout ao chamar a Launch Library 2', undefined, {
      cause: error,
    });
  }

  return new LaunchLibraryError(
    status ? `Launch Library 2 respondeu ${status}` : 'Falha de rede ao chamar a Launch Library 2',
    status,
    { cause: error },
  );
}
