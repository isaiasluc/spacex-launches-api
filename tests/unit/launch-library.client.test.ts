import nock from 'nock';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { LaunchLibraryClient } from '../../src/clients/launch-library/launch-library.client';
import { MemoryRequestBudget } from '../../src/clients/launch-library/request-budget';
import { ConcurrencyLimiter } from '../../src/lib/concurrency-limiter';
import {
  LaunchLibraryBusyError,
  LaunchLibraryError,
  LaunchLibraryRateLimitError,
} from '../../src/errors/launch-library.error';
import { makeLL2Launch, makeLL2Page } from '../factories/ll2-launch.factory';

const BASE = 'https://ll.test';
const page = { limit: 20, offset: 20 };

function createClient(
  budget = new MemoryRequestBudget(10),
  limiter = new ConcurrencyLimiter(2, 4),
) {
  return new LaunchLibraryClient({ baseURL: `${BASE}/2.3.0`, timeoutMs: 1_000, budget, limiter });
}

const ll2 = () => nock(BASE).get(/\/2\.3\.0\/launches\/.*/);

describe('LaunchLibraryClient', () => {
  beforeAll(() => nock.disableNetConnect());
  afterEach(() => nock.cleanAll());

  it('busca a lista filtrando SpaceX, paginada, detailed e sem os recentes', async () => {
    const launch = makeLL2Launch();
    const scope = nock(BASE)
      .get('/2.3.0/launches/upcoming/')
      .query({
        lsp__id: '121',
        limit: '20',
        offset: '20',
        mode: 'detailed',
        hide_recent_previous: 'true',
      })
      .reply(200, makeLL2Page([launch], 137));

    const result = await createClient().getUpcoming(page);

    expect(scope.isDone()).toBe(true);
    expect(result.total).toBe(137);
    expect(result.launches.map((l) => l.id)).toEqual([launch.id]);
  });

  it('usa /launches/previous/ para os passados', async () => {
    const scope = nock(BASE)
      .get('/2.3.0/launches/previous/')
      .query(true)
      .reply(200, makeLL2Page([]));

    await createClient().getPast(page);

    expect(scope.isDone()).toBe(true);
  });

  it('descarta um item inválido sem derrubar a lista', async () => {
    const valid = makeLL2Launch();
    ll2()
      .query(true)
      .reply(200, makeLL2Page([valid, { id: 'sem-o-resto' }], 2));

    const result = await createClient().getUpcoming(page);

    expect(result.launches.map((l) => l.id)).toEqual([valid.id]);
  });

  it('lança erro quando o envelope vem em formato inesperado', async () => {
    ll2().query(true).reply(200, { foo: 'bar' });

    await expect(createClient().getUpcoming(page)).rejects.toBeInstanceOf(LaunchLibraryError);
  });

  it('traduz 429 em LaunchLibraryRateLimitError e bloqueia novas chamadas', async () => {
    const budget = new MemoryRequestBudget(10);
    const client = createClient(budget);
    ll2().query(true).reply(429, {}, { 'Retry-After': '120' });

    const error = await client.getUpcoming(page).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(LaunchLibraryRateLimitError);
    expect((error as LaunchLibraryRateLimitError).retryAfterSeconds).toBe(120);
    // Não há mock para uma segunda chamada: se ela fosse feita, o nock acusaria.
    await expect(client.getUpcoming(page)).rejects.toBeInstanceOf(LaunchLibraryRateLimitError);
  });

  it('não chama a LL2 quando o orçamento acabou', async () => {
    const budget = new MemoryRequestBudget(1);
    await budget.tryConsume();

    await expect(createClient(budget).getUpcoming(page)).rejects.toBeInstanceOf(
      LaunchLibraryRateLimitError,
    );
  });

  it('com a fila cheia, recusa com LaunchLibraryBusyError sem chamar a LL2 nem gastar orçamento', async () => {
    const budget = new MemoryRequestBudget(10);
    const client = createClient(budget, new ConcurrencyLimiter(1, 0));
    const scope = ll2().query(true).delay(50).reply(200, makeLL2Page([]));

    const first = client.getUpcoming(page);
    const error = await client.getUpcoming(page).catch((e: unknown) => e);
    await first;

    expect(error).toBeInstanceOf(LaunchLibraryBusyError);
    expect((error as LaunchLibraryBusyError).retryAfterSeconds).toBe(5);
    expect(scope.isDone()).toBe(true);
    // Só a primeira chamada consumiu o orçamento.
    for (let i = 0; i < 9; i++) expect(await budget.tryConsume()).toBe(true);
    expect(await budget.tryConsume()).toBe(false);
  });

  it('traduz 5xx em LaunchLibraryError com o status', async () => {
    ll2().query(true).reply(503);

    await expect(createClient().getUpcoming(page)).rejects.toMatchObject({ status: 503 });
  });

  describe('getById', () => {
    it('devolve o lançamento quando é da SpaceX', async () => {
      const launch = makeLL2Launch();
      nock(BASE)
        .get(`/2.3.0/launches/${launch.id}/`)
        .query({ mode: 'detailed' })
        .reply(200, launch);

      expect((await createClient().getById(launch.id))?.id).toBe(launch.id);
    });

    it('devolve null quando o lançamento é de outra empresa', async () => {
      const launch = makeLL2Launch({ launch_service_provider: { id: 999 } });
      ll2().query(true).reply(200, launch);

      expect(await createClient().getById(launch.id)).toBeNull();
    });

    it('devolve null quando a LL2 responde 404', async () => {
      ll2().query(true).reply(404, { detail: 'Not found.' });

      expect(await createClient().getById('00000000-0000-4000-8000-000000000000')).toBeNull();
    });
  });
});
