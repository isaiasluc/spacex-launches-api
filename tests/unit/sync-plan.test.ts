import { describe, expect, it } from 'vitest';
import { type ListState, planSync } from '../../src/jobs/sync-plan';

const MINUTE = 60_000;
const NOW = 1_000 * MINUTE;
const HORIZON = 14 * MINUTE;

/** Página fresca por mais `minutes` minutos, numa lista com `total` lançamentos. */
const fresh = (minutes: number, total: number) => ({ freshUntil: NOW + minutes * MINUTE, total });

/** Lista com `pages` páginas em cache, todas frescas por `minutes` minutos. */
const list = (pages: number, total: number, minutes = 60): ListState =>
  Array.from({ length: pages }, () => fresh(minutes, total));

const plan = (upcoming: ListState, past: ListState) =>
  planSync({ upcoming, past }, NOW, HORIZON).map(
    ({ type, page, reason }) => `${type}:${page}:${reason}`,
  );

describe('planSync', () => {
  it('com tudo fresco, não busca nada', () => {
    expect(plan(list(7, 135), list(10, 600))).toEqual([]);
  });

  it('com o cache vazio, busca só as páginas 1 (sem elas não se sabe o total)', () => {
    expect(plan([], [])).toEqual(['upcoming:1:missing', 'past:1:missing']);
  });

  it('com as páginas 1 em cache, completa as que faltam até o total (upcoming antes de past)', () => {
    expect(plan(list(1, 45), list(1, 50))).toEqual([
      'upcoming:2:missing',
      'upcoming:3:missing',
      'past:2:missing',
      'past:3:missing',
    ]);
  });

  it('não passa da página 10, mesmo com mais lançamentos', () => {
    const past = list(1, 600);
    expect(plan(list(7, 135), past)).toHaveLength(9);
    expect(plan(list(7, 135), past).at(-1)).toBe('past:10:missing');
  });

  it('busca o que vence antes da próxima execução, e não o que vence depois', () => {
    const upcoming = list(7, 135);
    upcoming[3] = fresh(HORIZON / MINUTE, 135);
    upcoming[4] = fresh(HORIZON / MINUTE + 1, 135);

    expect(plan(upcoming, list(10, 600))).toEqual(['upcoming:4:expiring']);
  });

  it('ordem: páginas 1, depois as que faltam, depois as que vencem (a que vence antes primeiro)', () => {
    const upcoming = list(6, 135);
    upcoming[0] = fresh(5, 135);
    upcoming[2] = fresh(10, 135);
    upcoming[1] = fresh(2, 135);
    const past = list(10, 600);
    past[0] = fresh(1, 600);
    past[8] = fresh(3, 600);
    past[5] = undefined;

    expect(plan(upcoming, past)).toEqual([
      'upcoming:1:expiring',
      'past:1:expiring',
      'upcoming:7:missing',
      'past:6:missing',
      'upcoming:2:expiring',
      'upcoming:3:expiring',
      'past:9:expiring',
    ]);
  });
});
