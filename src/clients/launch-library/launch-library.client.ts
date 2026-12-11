import axios, { type AxiosInstance } from 'axios';
import { LaunchLibraryError, LaunchLibraryRateLimitError } from '../../errors/launch-library.error';
import { type LL2Launch, ll2LaunchSchema, ll2PaginatedSchema } from './ll2.schemas';

/** id da SpaceX na LL2. Filtrar por id é mais estável que por nome. */
export const SPACEX_LSP_ID = 121;

export interface LaunchLibraryClientOptions {
  baseURL: string;
  timeoutMs: number;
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

  constructor({ baseURL, timeoutMs }: LaunchLibraryClientOptions) {
    this.http = axios.create({
      baseURL,
      timeout: timeoutMs,
      headers: { Accept: 'application/json' },
    });
  }

  getUpcoming(page: PageParams): Promise<LL2Page> {
    return this.fetchLaunches('/launches/upcoming/', page);
  }

  getPast(page: PageParams): Promise<LL2Page> {
    return this.fetchLaunches('/launches/previous/', page);
  }

  private async fetchLaunches(path: string, { limit, offset }: PageParams): Promise<LL2Page> {
    let data: unknown;

    try {
      const response = await this.http.get<unknown>(path, {
        params: { lsp__id: SPACEX_LSP_ID, limit, offset, mode: 'detailed' },
      });
      data = response.data;
    } catch (error) {
      throw toLaunchLibraryError(error);
    }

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
        console.warn('Lançamento ignorado por formato inválido', parsed.error.issues);
      }
    }

    return { total: page.data.count, launches };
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
