import type {
  LaunchLibraryClient,
  LL2Page,
  PageParams,
} from '../clients/launch-library/launch-library.client';
import type { CacheProvider } from '../cache/cache-provider';
import type { LaunchDetailDTO, LaunchSummaryDTO } from '../dtos/launch.dto';
import { NotFoundError } from '../errors/app.error';
import { toLaunchDetail, toLaunchSummary } from '../mappers/launch.mapper';

export type LaunchListType = 'upcoming' | 'past';

export const PAGE_SIZE = 20;
export const MAX_PAGE = 10;

const MINUTE = 60;
const HOUR = 60 * MINUTE;

/**
 * TTL por tipo de página, pensando no limite de 15 req/h da LL2:
 * - upcoming p1 muda mais (datas/status): 15 min  -> 4 req/h
 * - past p1 só muda quando há lançamento:   30 min  -> 2 req/h
 * - páginas mais fundas mudam pouco (past é histórico).
 */
const TTL_SECONDS: Record<LaunchListType, { firstPage: number; otherPages: number }> = {
  upcoming: { firstPage: 15 * MINUTE, otherPages: 1 * HOUR },
  past: { firstPage: 30 * MINUTE, otherPages: 24 * HOUR },
};

interface CachedPage {
  total: number;
  items: LaunchSummaryDTO[];
}

export interface LaunchPage {
  data: LaunchSummaryDTO[];
  meta: { page: number; pageSize: number; total: number; hasMore: boolean };
}

const pageKey = (type: LaunchListType, page: number) => `launches:${type}:page:${page}`;
const detailKey = (id: string) => `launch:${id}`;

export class LaunchService {
  /** Requisições à LL2 em andamento, por chave. Evita chamadas duplicadas com cache vazio. */
  private readonly inFlight = new Map<string, Promise<CachedPage>>();

  constructor(
    private readonly client: LaunchLibraryClient,
    private readonly cache: CacheProvider,
  ) {}

  async list(type: LaunchListType, page: number): Promise<LaunchPage> {
    const { total, items } = await this.getPage(type, page);

    return {
      data: items,
      meta: { page, pageSize: PAGE_SIZE, total, hasMore: page * PAGE_SIZE < total },
    };
  }

  async getById(id: string): Promise<LaunchDetailDTO> {
    const cached = await this.cache.get<LaunchDetailDTO>(detailKey(id));
    if (cached) return cached;

    // Cache frio (ex.: servidor reiniciou e o usuário abriu o link do detalhe direto).
    // Carrega a primeira página das duas listas, que é onde está a maioria dos acessos.
    await Promise.all([this.getPage('upcoming', 1), this.getPage('past', 1)]);

    const detail = await this.cache.get<LaunchDetailDTO>(detailKey(id));
    if (!detail) throw new NotFoundError('Lançamento não encontrado');

    return detail;
  }

  private async getPage(type: LaunchListType, page: number): Promise<CachedPage> {
    const key = pageKey(type, page);

    const cached = await this.cache.get<CachedPage>(key);
    if (cached) return cached;

    const pending = this.inFlight.get(key);
    if (pending) return pending;

    const request = this.fetchAndCache(type, page).finally(() => this.inFlight.delete(key));
    this.inFlight.set(key, request);

    return request;
  }

  private async fetchAndCache(type: LaunchListType, page: number): Promise<CachedPage> {
    const params: PageParams = { limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE };
    const result: LL2Page =
      type === 'upcoming'
        ? await this.client.getUpcoming(params)
        : await this.client.getPast(params);

    const ttl = page === 1 ? TTL_SECONDS[type].firstPage : TTL_SECONDS[type].otherPages;
    const details = result.launches.map(toLaunchDetail);

    // Cada detalhe fica disponível para o GET /launches/:id sem nova chamada à LL2.
    await Promise.all(details.map((detail) => this.cache.set(detailKey(detail.id), detail, ttl)));

    const cachedPage: CachedPage = {
      total: result.total,
      items: result.launches.map(toLaunchSummary),
    };
    await this.cache.set(pageKey(type, page), cachedPage, ttl);

    return cachedPage;
  }
}
