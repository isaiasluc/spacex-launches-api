import { LaunchLibraryRateLimitError } from '../errors/launch-library.error';
import { type LaunchListType, MAX_PAGE } from '../services/launch-pages';
import type { LaunchService } from '../services/launch.service';
import { type ListState, type PlannedPage, planSync } from './sync-plan';

/** O que a sincronização usa do LaunchService (facilita trocar por um fake nos testes). */
export type SyncSource = Pick<LaunchService, 'refreshPage' | 'pageState'>;

export interface SyncOptions {
  /** Teto de chamadas à LL2 nesta execução, contando as novas tentativas. */
  maxCalls: number;
  /** Quanto falta para a próxima execução: o que vence antes disso é buscado agora. */
  horizonMs: number;
  now?: () => number;
}

export interface SyncResult {
  refreshed: PlannedPage[];
  failed: (PlannedPage & { error: string })[];
  calls: number;
  /** done: nada mais a buscar. max-calls: atingiu o teto da execução. budget: sem orçamento (ou 429). */
  stoppedBy: 'done' | 'max-calls' | 'budget';
}

/**
 * Uma execução do cron: planeja, busca a próxima página, planeja de novo e repete até não haver
 * mais o que buscar ou acabar o teto de chamadas. Planejar de novo a cada página faz a página 1,
 * quando estava fora do cache, revelar o total e as outras páginas da lista.
 *
 * As páginas são buscadas uma por vez (sem pressa: ninguém está esperando). Uma falha ganha uma
 * nova tentativa; se falhar de novo, a página fica para a próxima execução. Sem orçamento, para.
 *
 * Cada página entra no máximo uma vez por execução. Como o plano é refeito com o relógio atual,
 * numa execução lenta (timeouts da LL2) uma página recém-renovada já pode parecer "vencendo" de
 * novo, e seria buscada outra vez à toa.
 */
export async function runSync(source: SyncSource, options: SyncOptions): Promise<SyncResult> {
  const now = options.now ?? Date.now;
  const result: SyncResult = { refreshed: [], failed: [], calls: 0, stoppedBy: 'done' };
  const attempted = new Set<string>();
  const keyOf = ({ type, page }: PlannedPage) => `${type}:${page}`;

  for (;;) {
    const plan = planSync(await readStates(source), now(), options.horizonMs);
    const next = plan.find((item) => !attempted.has(keyOf(item)));
    if (!next) return result;
    if (result.calls >= options.maxCalls) {
      result.stoppedBy = 'max-calls';
      return result;
    }

    attempted.add(keyOf(next));
    let succeeded = false;
    let lastError: unknown;
    for (let attempt = 1; attempt <= 2 && result.calls < options.maxCalls; attempt++) {
      result.calls++;
      try {
        await source.refreshPage(next.type, next.page);
        succeeded = true;
        break;
      } catch (error) {
        if (error instanceof LaunchLibraryRateLimitError) {
          result.stoppedBy = 'budget';
          return result;
        }
        lastError = error;
      }
    }

    if (succeeded) {
      result.refreshed.push(next);
    } else {
      result.failed.push({ ...next, error: errorMessage(lastError) });
    }
  }
}

/** Lê o estado de todas as páginas que a API pode servir (o planejador descarta as além do total). */
async function readStates(source: SyncSource): Promise<Record<LaunchListType, ListState>> {
  const read = (type: LaunchListType) =>
    Promise.all(Array.from({ length: MAX_PAGE }, (_, i) => source.pageState(type, i + 1)));
  const [upcoming, past] = await Promise.all([read('upcoming'), read('past')]);
  return { upcoming, past };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
