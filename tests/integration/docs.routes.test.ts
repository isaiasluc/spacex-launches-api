import SwaggerParser from '@apidevtools/swagger-parser';
import type { OpenAPI } from 'openapi-types';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app';
import { MemoryCache } from '../../src/cache/memory.cache';
import { openApiSpec } from '../../src/docs/openapi';
import { LaunchService } from '../../src/services/launch.service';
import { createFakeDataSource } from '../factories/fake-data-source';

const app = createApp({
  launchService: new LaunchService(createFakeDataSource(), new MemoryCache()),
});

/** Rotas reais do Express, no formato do OpenAPI (/launches/:id -> /launches/{id}). */
const realRoutes = ['/health', '/launches/upcoming', '/launches/past', '/launches/{id}'];

describe('documentação OpenAPI', () => {
  it('é uma especificação OpenAPI válida', async () => {
    // O validate altera o objeto (resolve $refs), então validamos uma cópia.
    const spec = structuredClone(openApiSpec) as unknown as OpenAPI.Document;
    await expect(SwaggerParser.validate(spec)).resolves.toBeDefined();
  });

  it('documenta todas as rotas da API', () => {
    expect(Object.keys(openApiSpec.paths).sort()).toEqual([...realRoutes].sort());
  });

  it('GET /docs/openapi.json devolve a especificação', async () => {
    const res = await request(app).get('/docs/openapi.json');

    expect(res.status).toBe(200);
    expect(res.body.openapi).toBe('3.1.0');
  });

  it('GET /docs serve o Swagger UI', async () => {
    const res = await request(app).get('/docs/').redirects(1);

    expect(res.status).toBe(200);
    expect(res.text).toContain('swagger-ui');
  });
});
