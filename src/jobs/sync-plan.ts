import { type LaunchListType, pageCount } from '../services/launch-pages';
import type { PageState } from '../services/launch.service';

/** Estado em cache das páginas de uma lista: índice 0 = página 1. undefined = fora do cache. */
export type ListState = (PageState | undefined)[];

export interface PlannedPage {
  type: LaunchListType;
  page: number;
  /** missing: fora do cache. expiring: vence antes da próxima execução do cron. */
  reason: 'missing' | 'expiring';
}

const LIST_TYPES: LaunchListType[] = ['upcoming', 'past'];

/**
 * Decide quais páginas buscar na LL2 e em que ordem:
 * 1. página 1 de upcoming; 2. página 1 de past (as mais acessadas);
 * 3. páginas fora do cache (upcoming antes de past), para completar o que a API serve;
 * 4. demais páginas de upcoming que vencem antes da próxima execução (a que vence antes primeiro);
 * 5. idem para past.
 *
 * Sem a página 1 em cache não se sabe o total da lista, então as outras páginas dela ficam para
 * depois: o cron busca a página 1 e planeja de novo.
 *
 * @param horizonMs quanto falta para a próxima execução: o que vence antes disso entra no plano.
 */
export function planSync(
  states: Record<LaunchListType, ListState>,
  now: number,
  horizonMs: number,
): PlannedPage[] {
  const needs = (state: PageState | undefined): PlannedPage['reason'] | undefined => {
    if (!state) return 'missing';
    return state.freshUntil <= now + horizonMs ? 'expiring' : undefined;
  };

  const firstPages: PlannedPage[] = [];
  const missing: PlannedPage[] = [];
  const expiring: Record<LaunchListType, (PlannedPage & { freshUntil: number })[]> = {
    upcoming: [],
    past: [],
  };

  for (const type of LIST_TYPES) {
    const pages = states[type];
    const first = pages[0];
    const firstReason = needs(first);
    if (firstReason) firstPages.push({ type, page: 1, reason: firstReason });
    if (!first) continue;

    for (let page = 2; page <= pageCount(first.total); page++) {
      const state = pages[page - 1];
      const reason = needs(state);
      if (reason === 'missing') missing.push({ type, page, reason });
      if (reason === 'expiring' && state) {
        expiring[type].push({ type, page, reason, freshUntil: state.freshUntil });
      }
    }
  }

  const byExpiry = (items: (PlannedPage & { freshUntil: number })[]): PlannedPage[] =>
    items
      .sort((a, b) => a.freshUntil - b.freshUntil)
      .map(({ type, page, reason }) => ({ type, page, reason }));

  return [...firstPages, ...missing, ...byExpiry(expiring.upcoming), ...byExpiry(expiring.past)];
}
