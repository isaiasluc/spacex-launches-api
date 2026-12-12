import { ERROR_CODES } from '../errors/error-code';
import { MAX_PAGE, PAGE_SIZE } from '../services/launch.service';

/**
 * Especificação OpenAPI 3.1 da API, escrita à mão em TypeScript.
 * Fica junto do código (vai para o dist sem copiar arquivos) e é servida em /docs.
 * Em vez de tipar com os tipos do OpenAPI (que têm problemas na versão 3.1), quem garante
 * que a spec é válida é um teste com o swagger-parser, além de checar que todas as rotas
 * reais estão documentadas.
 */

type Schema = Record<string, unknown>;

const nullable = (schema: Schema): Schema => ({
  oneOf: [schema, { type: 'null' }],
});

const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });

const errorResponse = (description: string) => ({
  description,
  headers: { 'X-Request-Id': { $ref: '#/components/headers/XRequestId' } },
  content: { 'application/json': { schema: ref('ErrorResponse') } },
});

const listOperation = (type: 'upcoming' | 'past', summary: string, description: string) => ({
  tags: ['Launches'],
  operationId: type === 'upcoming' ? 'listUpcomingLaunches' : 'listPastLaunches',
  summary,
  description,
  parameters: [{ $ref: '#/components/parameters/Page' }],
  responses: {
    '200': {
      description: 'Página de lançamentos',
      headers: { 'X-Request-Id': { $ref: '#/components/headers/XRequestId' } },
      content: { 'application/json': { schema: ref('LaunchPage') } },
    },
    '400': errorResponse('Parâmetro `page` inválido'),
    '502': errorResponse('A Launch Library 2 falhou e não há dado em cache'),
    '503': { $ref: '#/components/responses/RateLimited' },
  },
});

export const openApiSpec = {
  openapi: '3.1.0',
  info: {
    title: 'SpaceX Launches API',
    version: '1.0.0',
    description: [
      'Lançamentos da SpaceX a partir da [Launch Library 2](https://thespacedevs.com/llapi).',
      '',
      'As respostas vêm de cache (Redis + memória) com stale-while-revalidate: o campo',
      '`meta.stale` indica quando o dado passou do tempo de frescor e está sendo atualizado',
      'em segundo plano. A LL2 permite 15 requisições por hora, então a API quase nunca',
      'depende dela em tempo real.',
    ].join('\n'),
  },
  tags: [
    { name: 'Launches', description: 'Lançamentos da SpaceX' },
    { name: 'Health', description: 'Status da API' },
  ],
  paths: {
    '/launches/upcoming': {
      get: listOperation(
        'upcoming',
        'Próximos lançamentos',
        'Lista paginada dos próximos lançamentos, do mais próximo para o mais distante. O primeiro item da página 1 é o próximo lançamento.',
      ),
    },
    '/launches/past': {
      get: listOperation(
        'past',
        'Lançamentos passados',
        'Lista paginada dos lançamentos passados, do mais recente para o mais antigo. O primeiro item da página 1 é o último lançamento.',
      ),
    },
    '/launches/{id}': {
      get: {
        tags: ['Launches'],
        operationId: 'getLaunchById',
        summary: 'Detalhe de um lançamento',
        description:
          'Sai do cache quando o lançamento já veio em alguma página. Se não estiver em cache, é buscado na LL2 (1 chamada). Ids inexistentes ficam 10 minutos em cache de 404.',
        parameters: [
          {
            name: 'id',
            in: 'path',
            required: true,
            description: 'UUID do lançamento na Launch Library 2',
            schema: { type: 'string', format: 'uuid' },
            example: '8fca9e92-5fe8-405e-8713-a4c9ccff9c95',
          },
        ],
        responses: {
          '200': {
            description: 'Detalhe do lançamento',
            headers: { 'X-Request-Id': { $ref: '#/components/headers/XRequestId' } },
            content: { 'application/json': { schema: ref('LaunchDetailResponse') } },
          },
          '400': errorResponse('Id não é um UUID válido'),
          '404': errorResponse('Lançamento não encontrado (ou não é da SpaceX)'),
          '502': errorResponse('A Launch Library 2 falhou'),
          '503': { $ref: '#/components/responses/RateLimited' },
        },
      },
    },
    '/health': {
      get: {
        tags: ['Health'],
        operationId: 'health',
        summary: 'Health check',
        responses: {
          '200': {
            description: 'API no ar',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['status', 'uptime', 'timestamp'],
                  properties: {
                    status: { type: 'string', const: 'ok' },
                    uptime: { type: 'integer', description: 'Segundos desde que o processo subiu' },
                    timestamp: { type: 'string', format: 'date-time' },
                  },
                },
              },
            },
          },
        },
      },
    },
  },
  components: {
    parameters: {
      Page: {
        name: 'page',
        in: 'query',
        required: false,
        description: `Página (${PAGE_SIZE} itens por página).`,
        schema: { type: 'integer', minimum: 1, maximum: MAX_PAGE, default: 1 },
      },
    },
    headers: {
      XRequestId: {
        description: 'Id da requisição (o mesmo do log). Reaproveita o X-Request-Id enviado.',
        schema: { type: 'string' },
      },
    },
    responses: {
      RateLimited: {
        description:
          'Sem chamadas disponíveis à LL2 (orçamento local ou 429) e nada em cache. Tente de novo após `Retry-After`.',
        headers: {
          'Retry-After': {
            description: 'Segundos até tentar de novo',
            schema: { type: 'integer' },
          },
          'X-Request-Id': { $ref: '#/components/headers/XRequestId' },
        },
        content: { 'application/json': { schema: ref('ErrorResponse') } },
      },
    },
    schemas: {
      CacheMeta: {
        type: 'object',
        required: ['cachedAt', 'stale'],
        properties: {
          cachedAt: {
            type: 'string',
            format: 'date-time',
            description: 'Quando o dado foi buscado na LL2',
          },
          stale: {
            type: 'boolean',
            description: 'true quando o dado venceu e está sendo revalidado (ou a LL2 está fora)',
          },
        },
      },
      LaunchSummary: {
        type: 'object',
        required: [
          'id',
          'name',
          'date',
          'datePrecision',
          'window',
          'status',
          'rocket',
          'mission',
          'launchpad',
          'image',
          'webcastLive',
          'failReason',
        ],
        properties: {
          id: { type: 'string', format: 'uuid' },
          name: { type: 'string', example: 'Falcon 9 Block 5 | NROL-53' },
          date: { type: 'string', format: 'date-time', description: 'Data prevista (NET), UTC' },
          datePrecision: {
            ...nullable({ type: 'string' }),
            description: 'Precisão da data: Second, Minute, Hour, Day, Month...',
            example: 'Minute',
          },
          window: {
            type: 'object',
            required: ['start', 'end'],
            properties: {
              start: nullable({ type: 'string', format: 'date-time' }),
              end: nullable({ type: 'string', format: 'date-time' }),
            },
          },
          status: {
            type: 'object',
            required: ['abbrev', 'name'],
            properties: {
              abbrev: { type: 'string', example: 'Go' },
              name: { type: 'string', example: 'Go for Launch' },
            },
          },
          rocket: { type: 'string', example: 'Falcon 9 Block 5' },
          mission: nullable({
            type: 'object',
            required: ['name', 'description', 'type', 'orbit'],
            properties: {
              name: { type: 'string' },
              description: nullable({ type: 'string' }),
              type: nullable({ type: 'string' }),
              orbit: nullable({ type: 'string' }),
            },
          }),
          launchpad: {
            type: 'object',
            required: ['name', 'location'],
            properties: {
              name: { type: 'string', example: 'Space Launch Complex 4E' },
              location: nullable({ type: 'string' }),
            },
          },
          image: nullable({
            type: 'object',
            required: ['url', 'thumbnail'],
            properties: {
              url: { type: 'string', format: 'uri' },
              thumbnail: nullable({ type: 'string', format: 'uri' }),
            },
          }),
          webcastLive: { type: 'boolean' },
          failReason: nullable({ type: 'string' }),
        },
      },
      LaunchLink: {
        type: 'object',
        required: ['title', 'url', 'type'],
        properties: {
          title: nullable({ type: 'string' }),
          url: { type: 'string', format: 'uri' },
          type: nullable({ type: 'string', examples: ['Official Page'] }),
        },
      },
      Webcast: {
        allOf: [
          ref('LaunchLink'),
          {
            type: 'object',
            required: ['publisher', 'live', 'startTime'],
            properties: {
              publisher: nullable({ type: 'string' }),
              live: { type: 'boolean' },
              startTime: nullable({ type: 'string', format: 'date-time' }),
            },
          },
        ],
      },
      LaunchDetail: {
        allOf: [
          ref('LaunchSummary'),
          {
            type: 'object',
            required: [
              'webcasts',
              'links',
              'timeline',
              'patch',
              'booster',
              'rocketSpecs',
              'updates',
            ],
            properties: {
              webcasts: { type: 'array', items: ref('Webcast') },
              links: { type: 'array', items: ref('LaunchLink') },
              timeline: {
                type: 'array',
                items: {
                  type: 'object',
                  required: ['relativeTime', 'event', 'description'],
                  properties: {
                    relativeTime: {
                      ...nullable({ type: 'string' }),
                      description: 'Duração ISO 8601 relativa ao T-0',
                      example: '-PT38M',
                    },
                    event: { type: 'string', example: 'GO for Prop Load' },
                    description: nullable({ type: 'string' }),
                  },
                },
              },
              patch: nullable({
                type: 'object',
                required: ['name', 'imageUrl'],
                properties: {
                  name: { type: 'string' },
                  imageUrl: { type: 'string', format: 'uri' },
                },
              }),
              booster: nullable({
                type: 'object',
                required: ['serial', 'flightNumber', 'reused', 'landing'],
                properties: {
                  serial: nullable({ type: 'string', examples: ['B1097'] }),
                  flightNumber: nullable({ type: 'integer' }),
                  reused: nullable({ type: 'boolean' }),
                  landing: nullable({
                    type: 'object',
                    required: ['attempt', 'success', 'type', 'location'],
                    properties: {
                      attempt: nullable({ type: 'boolean' }),
                      success: nullable({ type: 'boolean' }),
                      type: nullable({ type: 'string', examples: ['RTLS', 'ASDS'] }),
                      location: nullable({ type: 'string', examples: ['LZ-4', 'OCISLY'] }),
                    },
                  }),
                },
              }),
              rocketSpecs: {
                type: 'object',
                required: [
                  'description',
                  'reusable',
                  'lengthM',
                  'diameterM',
                  'launchMassT',
                  'thrustKN',
                  'leoCapacityKg',
                  'gtoCapacityKg',
                ],
                properties: {
                  description: nullable({ type: 'string' }),
                  reusable: nullable({ type: 'boolean' }),
                  lengthM: nullable({ type: 'number' }),
                  diameterM: nullable({ type: 'number' }),
                  launchMassT: nullable({ type: 'number' }),
                  thrustKN: nullable({ type: 'number' }),
                  leoCapacityKg: nullable({ type: 'number' }),
                  gtoCapacityKg: nullable({ type: 'number' }),
                },
              },
              updates: {
                type: 'array',
                items: {
                  type: 'object',
                  required: ['comment', 'createdAt', 'url'],
                  properties: {
                    comment: { type: 'string' },
                    createdAt: { type: 'string', format: 'date-time' },
                    url: nullable({ type: 'string', format: 'uri' }),
                  },
                },
              },
            },
          },
        ],
      },
      LaunchPage: {
        type: 'object',
        required: ['data', 'meta'],
        properties: {
          data: { type: 'array', items: ref('LaunchSummary') },
          meta: {
            allOf: [
              {
                type: 'object',
                required: ['page', 'pageSize', 'total', 'hasMore'],
                properties: {
                  page: { type: 'integer', example: 1 },
                  pageSize: { type: 'integer', example: PAGE_SIZE },
                  total: { type: 'integer', description: 'Total de lançamentos na lista' },
                  hasMore: {
                    type: 'boolean',
                    description: 'Se existe próxima página ("ver mais")',
                  },
                },
              },
              ref('CacheMeta'),
            ],
          },
        },
      },
      LaunchDetailResponse: {
        type: 'object',
        required: ['data', 'meta'],
        properties: {
          data: ref('LaunchDetail'),
          meta: ref('CacheMeta'),
        },
      },
      ErrorResponse: {
        type: 'object',
        required: ['error'],
        properties: {
          error: {
            type: 'object',
            required: ['code', 'message', 'requestId'],
            properties: {
              code: {
                type: 'string',
                enum: [...ERROR_CODES],
                description: [
                  'Tipo do erro, estável para o cliente decidir o que mostrar:',
                  '- `VALIDATION_ERROR` (400): parâmetro inválido',
                  '- `NOT_FOUND` (404): lançamento inexistente ou que não é da SpaceX',
                  '- `ROUTE_NOT_FOUND` (404): rota inexistente',
                  '- `UPSTREAM_ERROR` (502): a LL2 falhou e não há cache',
                  '- `UPSTREAM_RATE_LIMITED` (503): sem chamadas à LL2 e sem cache',
                  '- `INTERNAL_ERROR` (500): erro inesperado',
                ].join('\n'),
                example: 'NOT_FOUND',
              },
              message: { type: 'string', example: 'Lançamento não encontrado' },
              requestId: { type: 'string' },
              details: {
                type: 'object',
                description: 'Erros de validação (zod), só no 400',
                properties: {
                  formErrors: { type: 'array', items: { type: 'string' } },
                  fieldErrors: {
                    type: 'object',
                    additionalProperties: { type: 'array', items: { type: 'string' } },
                  },
                },
              },
            },
          },
        },
      },
    },
  },
};
