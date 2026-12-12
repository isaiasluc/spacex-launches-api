import type {
  LaunchLibraryClient,
  LL2Page,
  PageParams,
} from '../clients/launch-library/launch-library.client';
import { logger } from '../lib/logger';
import type { CacheProvider } from '../cache/cache-provider';
import type { CacheMetaDTO, LaunchDetailDTO, LaunchSummaryDTO } from '../dtos/launch.dto';
import { NotFoundError } from '../errors/app.error';
import { toLaunchDetail, toLaunchSummary } from '../mappers/launch.mapper';

export type LaunchListType = 'upcoming' | 'past';

/** O service depende só destes métodos do client (facilita trocar por um fake nos testes). */
export type LaunchDataSource = Pick<LaunchLibraryClient, 'getUpcoming' | 'getPast' | 'getById'>;

export const PAGE_SIZE = 20;
export const MAX_PAGE = 10;

const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/**
 * TTL "lógico" (frescor) por tipo de página, pensando no limite de 15 req/h da LL2:
 * - upcoming p1 muda mais (datas/status): 15 min  -> 4 req/h
 * - past p1 só muda quando há lançamento:   30 min  -> 2 req/h
 * - páginas mais fundas mudam pouco (past é histórico).
 */
const FRESH_TTL_SECONDS: Record<LaunchListType, { firstPage: number; otherPages: number }> = {
  upcoming: { firstPage: 15 * MINUTE, otherPages: 1 * HOUR },
  past: { firstPage: 30 * MINUTE, otherPages: 1 * DAY },
};
/** Detalhe buscado direto por id (lançamento fora das páginas em cache). */
const DETAIL_FRESH_TTL_SECONDS = 30 * MINUTE;
/**
 * TTL "físico": quanto o dado fica guardado depois de vencer.
 * É o que permite responder com dado antigo se a LL2 cair ou bloquear.
 */
const STALE_TTL_SECONDS = 7 * DAY;
/** Id que não existe (ou não é da SpaceX): não gastamos chamada de novo por 10 min. */
const NOT_FOUND_TTL_SECONDS = 10 * MINUTE;

/** O que guardamos no cache: o dado + quando foi buscado + até quando é "fresco". */
interface CacheEntry<T> {
  data: T;
  fetchedAt: number;
  freshUntil: number;
}

interface CachedPage {
  total: number;
  items: LaunchSummaryDTO[];
}

export interface LaunchPage {
  data: LaunchSummaryDTO[];
  meta: { page: number; pageSize: number; total: number; hasMore: boolean } & CacheMetaDTO;
}

export interface LaunchDetailResponse {
  data: LaunchDetailDTO;
  meta: CacheMetaDTO;
}

const pageKey = (type: LaunchListType, page: number) => `launches:${type}:page:${page}`;
const detailKey = (id: string) => `launch:${id}`;
const notFoundKey = (id: string) => `launch:${id}:not-found`;

export class LaunchService {
  /** Buscas à LL2 em andamento, por chave. Evita chamadas duplicadas simultâneas. */
  private readonly inFlight = new Map<string, Promise<CacheEntry<unknown>>>();

  constructor(
    private readonly client: LaunchDataSource,
    private readonly cache: CacheProvider,
    private readonly now: () => number = Date.now,
  ) {}

  async list(type: LaunchListType, page: number): Promise<LaunchPage> {
    const freshTtl =
      page === 1 ? FRESH_TTL_SECONDS[type].firstPage : FRESH_TTL_SECONDS[type].otherPages;
    const entry = await this.getWithSwr(pageKey(type, page), freshTtl, () =>
      this.fetchPage(type, page, freshTtl),
    );
    const { total, items } = entry.data;

    return {
      data: items,
      meta: {
        page,
        pageSize: PAGE_SIZE,
        total,
        hasMore: page * PAGE_SIZE < total,
        ...this.cacheMeta(entry),
      },
    };
  }

  async getById(id: string): Promise<LaunchDetailResponse> {
    // 1. Já veio em alguma página (fresco ou não): responde sem chamar a LL2.
    //    Quem atualiza esse detalhe é o refresh da página onde ele está.
    const cached = await this.cache.get<CacheEntry<LaunchDetailDTO>>(detailKey(id));
    if (cached) return { data: cached.data, meta: this.cacheMeta(cached) };

    // 2. Já sabemos que não existe.
    if (await this.cache.get<true>(notFoundKey(id))) {
      throw new NotFoundError('Lançamento não encontrado');
    }

    // 3. Fora do cache (ex.: link direto para um item da página 3 após um restart): 1 chamada.
    const entry = await this.dedupe(detailKey(id), async () => {
      const launch = await this.client.getById(id);
      if (!launch) {
        await this.cache.set(notFoundKey(id), true, NOT_FOUND_TTL_SECONDS);
        return null;
      }
      return this.store(detailKey(id), toLaunchDetail(launch), DETAIL_FRESH_TTL_SECONDS);
    });

    if (!entry) throw new NotFoundError('Lançamento não encontrado');
    return { data: entry.data, meta: this.cacheMeta(entry) };
  }

  /**
   * Stale-while-revalidate:
   * - fresco: responde do cache;
   * - vencido: responde do cache na hora e atualiza em segundo plano;
   *   se a atualização falhar (429, LL2 fora), o dado antigo continua valendo;
   * - ausente: busca e espera (aqui um erro da LL2 chega ao cliente).
   */
  private async getWithSwr<T>(
    key: string,
    freshTtl: number,
    fetcher: () => Promise<CacheEntry<T>>,
  ): Promise<CacheEntry<T>> {
    const cached = await this.cache.get<CacheEntry<T>>(key);

    if (cached && cached.freshUntil > this.now()) return cached;

    if (cached) {
      this.dedupe(key, fetcher).catch((error: unknown) => {
        logger.warn({ key, err: error }, 'Revalidação falhou, servindo dado antigo');
      });
      return cached;
    }

    return this.dedupe(key, fetcher);
  }

  private dedupe<T>(key: string, fetcher: () => Promise<T>): Promise<T> {
    const pending = this.inFlight.get(key);
    if (pending) return pending as Promise<T>;

    const request = fetcher().finally(() => this.inFlight.delete(key));
    this.inFlight.set(key, request as Promise<CacheEntry<unknown>>);
    return request;
  }

  private async fetchPage(
    type: LaunchListType,
    page: number,
    freshTtl: number,
  ): Promise<CacheEntry<CachedPage>> {
    const params: PageParams = { limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE };
    const result: LL2Page =
      type === 'upcoming'
        ? await this.client.getUpcoming(params)
        : await this.client.getPast(params);

    // Cada detalhe fica disponível para o GET /launches/:id sem nova chamada à LL2.
    await Promise.all(
      result.launches.map((launch) =>
        this.store(detailKey(launch.id), toLaunchDetail(launch), freshTtl),
      ),
    );

    return this.store(
      pageKey(type, page),
      { total: result.total, items: result.launches.map(toLaunchSummary) },
      freshTtl,
    );
  }

  private async store<T>(key: string, data: T, freshTtl: number): Promise<CacheEntry<T>> {
    const now = this.now();
    const entry: CacheEntry<T> = { data, fetchedAt: now, freshUntil: now + freshTtl * 1000 };
    await this.cache.set(key, entry, STALE_TTL_SECONDS);
    return entry;
  }

  private cacheMeta(entry: CacheEntry<unknown>): CacheMetaDTO {
    return {
      cachedAt: new Date(entry.fetchedAt).toISOString(),
      stale: entry.freshUntil <= this.now(),
    };
  }
}
