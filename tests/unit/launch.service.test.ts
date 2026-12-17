import { beforeEach, describe, expect, it } from 'vitest';
import { MemoryCache } from '../../src/cache/memory.cache';
import { ll2LaunchSchema } from '../../src/clients/launch-library/ll2.schemas';
import { NotFoundError } from '../../src/errors/app.error';
import { LaunchLibraryRateLimitError } from '../../src/errors/launch-library.error';
import { LaunchService } from '../../src/services/launch.service';
import { createFakeDataSource, makePage } from '../factories/fake-data-source';
import { makeLL2Launch } from '../factories/ll2-launch.factory';

const MINUTE = 60_000;
/** Deixa a revalidação em segundo plano terminar. */
const flush = () => new Promise((resolve) => setImmediate(resolve));

describe('LaunchService', () => {
  let now: number;
  let source: ReturnType<typeof createFakeDataSource>;
  let service: LaunchService;

  beforeEach(() => {
    now = Date.parse('2026-12-11T12:00:00Z');
    source = createFakeDataSource();
    service = new LaunchService(source, new MemoryCache(() => now), () => now);
  });

  describe('list', () => {
    it('busca a página certa na LL2 e monta o meta', async () => {
      source.getPast.mockResolvedValue(makePage(20, 754));

      const result = await service.list('past', 3);

      expect(source.getPast).toHaveBeenCalledWith({ limit: 20, offset: 40 });
      expect(result.data).toHaveLength(20);
      expect(result.meta).toEqual({
        page: 3,
        pageSize: 20,
        total: 754,
        hasMore: true,
        cachedAt: '2026-12-11T12:00:00.000Z',
        stale: false,
      });
    });

    it('marca hasMore=false na última página', async () => {
      source.getUpcoming.mockResolvedValue(makePage(17, 137));

      expect((await service.list('upcoming', 7)).meta.hasMore).toBe(false);
    });

    it('responde do cache enquanto o dado está fresco', async () => {
      await service.list('upcoming', 1);
      now += 14 * MINUTE;
      await service.list('upcoming', 1);

      expect(source.getUpcoming).toHaveBeenCalledTimes(1);
    });

    it('faz uma única chamada para requisições simultâneas com cache vazio', async () => {
      await Promise.all(Array.from({ length: 5 }, () => service.list('upcoming', 1)));

      expect(source.getUpcoming).toHaveBeenCalledTimes(1);
    });

    it('vencido: responde o dado antigo na hora e atualiza em segundo plano', async () => {
      const first = await service.list('upcoming', 1);
      source.getUpcoming.mockResolvedValue(makePage());
      now += 16 * MINUTE;

      const stale = await service.list('upcoming', 1);
      expect(stale.meta.stale).toBe(true);
      expect(stale.data).toEqual(first.data);

      await flush();
      const fresh = await service.list('upcoming', 1);
      expect(source.getUpcoming).toHaveBeenCalledTimes(2);
      expect(fresh.meta.stale).toBe(false);
      expect(fresh.data).not.toEqual(first.data);
    });

    it('continua servindo o dado antigo se a LL2 bloquear (429)', async () => {
      const first = await service.list('upcoming', 1);
      source.getUpcoming.mockRejectedValue(new LaunchLibraryRateLimitError(60));
      now += 16 * MINUTE;

      const result = await service.list('upcoming', 1);
      await flush();

      expect(result.data).toEqual(first.data);
      expect(result.meta.stale).toBe(true);
    });

    it('mantém as páginas 2+ de upcoming frescas por 3 h', async () => {
      await service.list('upcoming', 2);

      now += 179 * MINUTE;
      expect((await service.list('upcoming', 2)).meta.stale).toBe(false);

      now += 2 * MINUTE;
      expect((await service.list('upcoming', 2)).meta.stale).toBe(true);
      await flush();
      expect(source.getUpcoming).toHaveBeenCalledTimes(2);
    });

    it('responde vazio sem chamar a LL2 para página além do total', async () => {
      source.getUpcoming.mockResolvedValue(makePage(20, 135));
      await service.list('upcoming', 1);

      const result = await service.list('upcoming', 8);

      expect(source.getUpcoming).toHaveBeenCalledTimes(1);
      expect(result.data).toEqual([]);
      expect(result.meta).toMatchObject({ page: 8, total: 135, hasMore: false, stale: false });
    });

    it('busca na LL2 a última página com itens, mesmo sabendo o total', async () => {
      source.getUpcoming.mockResolvedValue(makePage(20, 135));
      await service.list('upcoming', 1);

      await service.list('upcoming', 7);

      expect(source.getUpcoming).toHaveBeenLastCalledWith({ limit: 20, offset: 120 });
    });

    it('sem a página 1 em cache, busca a página pedida na LL2', async () => {
      source.getUpcoming.mockResolvedValue(makePage(0, 135));

      await service.list('upcoming', 8);

      expect(source.getUpcoming).toHaveBeenCalledWith({ limit: 20, offset: 140 });
    });

    it('propaga o erro quando não há nada em cache', async () => {
      source.getUpcoming.mockRejectedValue(new LaunchLibraryRateLimitError(60));

      await expect(service.list('upcoming', 1)).rejects.toBeInstanceOf(LaunchLibraryRateLimitError);
    });
  });

  describe('refreshPage e pageState', () => {
    it('pageState devolve undefined para página fora do cache', async () => {
      expect(await service.pageState('upcoming', 1)).toBeUndefined();
    });

    it('refreshPage busca na LL2 mesmo com a página fresca e regrava a validade', async () => {
      source.getUpcoming.mockResolvedValue(makePage(20, 135));
      await service.list('upcoming', 2);
      now += 10 * MINUTE;

      await service.refreshPage('upcoming', 2);

      expect(source.getUpcoming).toHaveBeenCalledTimes(2);
      expect(source.getUpcoming).toHaveBeenLastCalledWith({ limit: 20, offset: 20 });
      expect(await service.pageState('upcoming', 2)).toEqual({
        freshUntil: now + 3 * 60 * MINUTE,
        total: 135,
      });
    });

    it('refreshPage também guarda o detalhe de cada lançamento', async () => {
      const page = makePage(2);
      source.getPast.mockResolvedValue(page);

      await service.refreshPage('past', 1);

      await service.getById(page.launches[0]?.id ?? '');
      expect(source.getById).not.toHaveBeenCalled();
    });
  });

  describe('getById', () => {
    it('serve o detalhe de um lançamento que veio numa página, sem nova chamada', async () => {
      const page = makePage(3);
      source.getUpcoming.mockResolvedValue(page);
      await service.list('upcoming', 1);

      const id = page.launches[1]?.id ?? '';
      const result = await service.getById(id);

      expect(result.data.id).toBe(id);
      expect(source.getById).not.toHaveBeenCalled();
    });

    it('busca na LL2 pelo id quando não está em cache e guarda o resultado', async () => {
      const launch = ll2LaunchSchema.parse(makeLL2Launch());
      source.getById.mockResolvedValue(launch);

      expect((await service.getById(launch.id)).data.id).toBe(launch.id);
      await service.getById(launch.id);

      expect(source.getById).toHaveBeenCalledTimes(1);
    });

    it('responde 404 e guarda a ausência para não gastar outra chamada', async () => {
      const id = '00000000-0000-4000-8000-000000000000';

      await expect(service.getById(id)).rejects.toBeInstanceOf(NotFoundError);
      await expect(service.getById(id)).rejects.toBeInstanceOf(NotFoundError);
      expect(source.getById).toHaveBeenCalledTimes(1);

      now += 11 * MINUTE;
      await expect(service.getById(id)).rejects.toBeInstanceOf(NotFoundError);
      expect(source.getById).toHaveBeenCalledTimes(2);
    });
  });
});
