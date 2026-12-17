/**
 * Regras das páginas de lançamentos, compartilhadas pela API (LaunchService) e pelo job de
 * sincronização: tamanho, quantidade, chave no cache e por quanto tempo cada página vale.
 */

export type LaunchListType = 'upcoming' | 'past';

export const PAGE_SIZE = 20;
export const MAX_PAGE = 10;

const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/**
 * TTL "lógico" (frescor) por tipo de página, pensando no limite de 15 req/h da LL2.
 * O job de sincronização mantém todas as páginas frescas; o custo em chamadas por hora é:
 * - upcoming p1 muda mais (datas/status):        15 min -> 4 req/h
 * - upcoming p2+ são lançamentos distantes:        3 h  -> ~2 req/h (6 páginas)
 * - past p1 só muda quando há lançamento:          30 min -> 2 req/h
 * - past p2+ é histórico:                           1 dia -> ~0,4 req/h (9 páginas)
 * Total ~8,4 req/h, deixando folga para a API.
 */
const FRESH_TTL_SECONDS: Record<LaunchListType, { firstPage: number; otherPages: number }> = {
  upcoming: { firstPage: 15 * MINUTE, otherPages: 3 * HOUR },
  past: { firstPage: 30 * MINUTE, otherPages: 1 * DAY },
};

export function freshTtlSeconds(type: LaunchListType, page: number): number {
  const ttl = FRESH_TTL_SECONDS[type];
  return page === 1 ? ttl.firstPage : ttl.otherPages;
}

export const pageKey = (type: LaunchListType, page: number) => `launches:${type}:page:${page}`;

/** Uma página começa depois do último lançamento quando o offset dela já passou do total. */
export const isPastTotal = (page: number, total: number) => (page - 1) * PAGE_SIZE >= total;

/** Quantas páginas a API serve para uma lista com esse total (pelo menos 1, no máximo MAX_PAGE). */
export const pageCount = (total: number) =>
  Math.min(MAX_PAGE, Math.max(1, Math.ceil(total / PAGE_SIZE)));
