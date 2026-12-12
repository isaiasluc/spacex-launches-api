import { Router } from 'express';
import helmet from 'helmet';
import swaggerUi from 'swagger-ui-express';
import { openApiSpec } from '../docs/openapi';

/**
 * GET /docs              Swagger UI
 * GET /docs/openapi.json especificação crua (para gerar clients, importar no Postman etc.)
 *
 * A CSP padrão do helmet pode bloquear recursos do Swagger UI (por exemplo, o
 * upgrade-insecure-requests quando a API roda em http://localhost), então ela fica
 * desligada só aqui. Este router é montado antes do helmet global, que segue valendo
 * para o resto da API.
 */
export function createDocsRouter() {
  const router = Router();

  router.use(helmet({ contentSecurityPolicy: false }));
  router.get('/openapi.json', (_req, res) => {
    res.json(openApiSpec);
  });
  router.use(
    '/',
    swaggerUi.serve,
    swaggerUi.setup(openApiSpec, { customSiteTitle: 'SpaceX Launches API' }),
  );

  return router;
}
