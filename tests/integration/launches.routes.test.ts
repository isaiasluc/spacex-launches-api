import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app';
import { MemoryCache } from '../../src/cache/memory.cache';
import { ll2LaunchSchema } from '../../src/clients/launch-library/ll2.schemas';
import {
  LaunchLibraryError,
  LaunchLibraryRateLimitError,
} from '../../src/errors/launch-library.error';
import { LaunchService } from '../../src/services/launch.service';
import { createFakeDataSource, makePage } from '../factories/fake-data-source';
import { makeLL2Launch } from '../factories/ll2-launch.factory';

describe('rotas /launches', () => {
  let source: ReturnType<typeof createFakeDataSource>;
  let app: ReturnType<typeof createApp>;

  beforeEach(() => {
    source = createFakeDataSource();
    app = createApp({ launchService: new LaunchService(source, new MemoryCache()) });
  });

  it('GET /health responde ok', async () => {
    const res = await request(app).get('/health');

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
  });

  it('GET /launches/upcoming devolve a lista paginada', async () => {
    source.getUpcoming.mockResolvedValue(makePage(20, 137));

    const res = await request(app).get('/launches/upcoming');

    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(20);
    expect(res.body.meta).toMatchObject({ page: 1, pageSize: 20, total: 137, hasMore: true });
    expect(res.headers['x-request-id']).toBeDefined();
  });

  it('GET /launches/past?page=2 repassa a página', async () => {
    await request(app).get('/launches/past?page=2');

    expect(source.getPast).toHaveBeenCalledWith({ limit: 20, offset: 20 });
  });

  it.each(['0', '11', 'abc'])('GET /launches/upcoming?page=%s responde 400', async (page) => {
    const res = await request(app).get(`/launches/upcoming?page=${page}`);

    expect(res.status).toBe(400);
    expect(res.body.error.details.fieldErrors.page).toBeDefined();
    expect(source.getUpcoming).not.toHaveBeenCalled();
  });

  it('GET /launches/:id devolve o detalhe', async () => {
    const launch = ll2LaunchSchema.parse(makeLL2Launch());
    source.getById.mockResolvedValue(launch);

    const res = await request(app).get(`/launches/${launch.id}`);

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ id: launch.id, booster: { serial: 'B1090' } });
    expect(res.body.meta.stale).toBe(false);
  });

  it('GET /launches/:id com id inválido responde 400', async () => {
    const res = await request(app).get('/launches/abc');

    expect(res.status).toBe(400);
    expect(res.body.error).toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(res.body.error.details).toBeDefined();
    expect(source.getById).not.toHaveBeenCalled();
  });

  it('GET /launches/:id inexistente responde 404', async () => {
    const res = await request(app).get('/launches/00000000-0000-4000-8000-000000000000');

    expect(res.status).toBe(404);
    expect(res.body.error).toMatchObject({
      code: 'NOT_FOUND',
      message: 'Lançamento não encontrado',
    });
    expect(res.body.error.requestId).toBe(res.headers['x-request-id']);
  });

  it('responde 503 com Retry-After quando não há chamadas disponíveis e nada em cache', async () => {
    source.getUpcoming.mockRejectedValue(new LaunchLibraryRateLimitError(300));

    const res = await request(app).get('/launches/upcoming');

    expect(res.status).toBe(503);
    expect(res.headers['retry-after']).toBe('300');
    expect(res.body.error.code).toBe('UPSTREAM_RATE_LIMITED');
  });

  it('responde 502 quando a LL2 falha', async () => {
    source.getUpcoming.mockRejectedValue(new LaunchLibraryError('LL2 respondeu 500', 500));

    const res = await request(app).get('/launches/upcoming');

    expect(res.status).toBe(502);
    expect(res.body.error).toMatchObject({
      code: 'UPSTREAM_ERROR',
      message: 'Falha ao consultar o serviço de lançamentos',
    });
  });

  it('responde 404 em JSON para rota desconhecida', async () => {
    const res = await request(app).get('/nada');

    expect(res.status).toBe(404);
    expect(res.body.error).toMatchObject({
      code: 'ROUTE_NOT_FOUND',
      message: 'Rota não encontrada',
    });
  });

  it('responde 500 com INTERNAL_ERROR sem vazar a mensagem de um erro inesperado', async () => {
    source.getUpcoming.mockRejectedValue(new Error('segredo interno'));

    const res = await request(app).get('/launches/upcoming');

    expect(res.status).toBe(500);
    expect(res.body.error).toMatchObject({ code: 'INTERNAL_ERROR', message: 'Erro interno' });
    expect(JSON.stringify(res.body)).not.toContain('segredo');
  });

  it('reaproveita o X-Request-Id enviado pelo cliente', async () => {
    const res = await request(app).get('/health').set('X-Request-Id', 'abc-123');

    expect(res.headers['x-request-id']).toBe('abc-123');
  });
});
