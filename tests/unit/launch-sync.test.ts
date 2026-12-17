import { describe, expect, it, vi } from 'vitest';
import { runSync, type SyncSource } from '../../src/jobs/launch-sync';
import {
  LaunchLibraryError,
  LaunchLibraryRateLimitError,
} from '../../src/errors/launch-library.error';
import { freshTtlSeconds, type LaunchListType } from '../../src/services/launch-pages';
import type { PageState } from '../../src/services/launch.service';

const NOW = 1_000_000_000;
const HORIZON = 14 * 60_000;
const TOTALS: Record<LaunchListType, number> = { upcoming: 45, past: 600 };

/**
 * Fonte falsa: guarda o estado das páginas em memória. refreshPage grava a página como a de
 * verdade grava no Redis; `failures` faz uma página falhar as próximas N vezes.
 */
function createSource(failures: Record<string, unknown[]> = {}) {
  const states = new Map<string, PageState>();
  const source = {
    pageState: vi.fn((type: LaunchListType, page: number) =>
      Promise.resolve(states.get(`${type}:${page}`)),
    ),
    refreshPage: vi.fn((type: LaunchListType, page: number) => {
      const error = failures[`${type}:${page}`]?.shift();
      if (error) return Promise.reject(error);
      states.set(`${type}:${page}`, {
        freshUntil: NOW + freshTtlSeconds(type, page) * 1000,
        total: TOTALS[type],
      });
      return Promise.resolve();
    }),
  } satisfies SyncSource;
  return { source, states };
}

const pages = (items: { type: string; page: number }[]) => items.map((i) => `${i.type}:${i.page}`);
const sync = (source: SyncSource, maxCalls = 100) =>
  runSync(source, { maxCalls, horizonMs: HORIZON, now: () => NOW });

describe('runSync', () => {
  it('com o cache vazio, busca as páginas 1 e depois as que elas revelam', async () => {
    const { source } = createSource();

    const result = await sync(source, 6);

    expect(pages(result.refreshed)).toEqual([
      'upcoming:1',
      'past:1',
      'upcoming:2',
      'upcoming:3',
      'past:2',
      'past:3',
    ]);
    expect(result).toMatchObject({ calls: 6, stoppedBy: 'max-calls', failed: [] });
  });

  it('para quando não há mais nada a buscar', async () => {
    const { source } = createSource();

    const result = await sync(source);

    // upcoming: 45 lançamentos = 3 páginas; past: até a página 10.
    expect(result.refreshed).toHaveLength(13);
    expect(result.stoppedBy).toBe('done');
    // As páginas 1 de upcoming (15 min) vencem antes da próxima execução, mas já foram buscadas
    // nesta: o plano não as repete na mesma execução porque agora estão frescas por 15 min > 14.
    expect(source.refreshPage).toHaveBeenCalledTimes(13);
  });

  it('tenta de novo uma vez quando a LL2 falha', async () => {
    const { source } = createSource({ 'upcoming:1': [new LaunchLibraryError('Timeout')] });

    const result = await sync(source, 3);

    expect(pages(result.refreshed)).toEqual(['upcoming:1', 'past:1']);
    expect(source.refreshPage).toHaveBeenCalledTimes(3);
    expect(result.calls).toBe(3);
  });

  it('depois de duas falhas, deixa a página para a próxima execução e segue com as outras', async () => {
    const timeout = new LaunchLibraryError('Timeout');
    const { source } = createSource({ 'upcoming:1': [timeout, timeout] });

    const result = await sync(source, 3);

    expect(result.failed).toEqual([
      { type: 'upcoming', page: 1, reason: 'missing', error: 'Timeout' },
    ]);
    expect(pages(result.refreshed)).toEqual(['past:1']);
  });

  it('para na hora quando acaba o orçamento (ou a LL2 manda esperar)', async () => {
    const { source } = createSource({ 'past:1': [new LaunchLibraryRateLimitError(60)] });

    const result = await sync(source);

    expect(pages(result.refreshed)).toEqual(['upcoming:1']);
    expect(result).toMatchObject({ calls: 2, stoppedBy: 'budget', failed: [] });
  });

  it('não começa uma nova tentativa sem chamadas sobrando', async () => {
    const { source } = createSource({ 'upcoming:1': [new LaunchLibraryError('Timeout')] });

    const result = await sync(source, 1);

    expect(source.refreshPage).toHaveBeenCalledTimes(1);
    expect(result.failed).toHaveLength(1);
    expect(result.stoppedBy).toBe('max-calls');
  });
});
