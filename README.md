# spacex-launches-api

![CI](../../actions/workflows/ci.yml/badge.svg)

API em **Node.js + TypeScript + Express** que consome a [Launch Library 2](https://thespacedevs.com/llapi) (LL2) e expõe os lançamentos da **SpaceX**: próximos, passados (com paginação) e o detalhe de cada lançamento.

**No ar:** https://spacex-launches-api-production.up.railway.app (Railway, com Redis), consumida pelo front em https://spacex-launches-web-alpha.vercel.app ([spacex-launches-web](https://github.com/isaiasluc/spacex-launches-web)). Docs em [`/docs`](https://spacex-launches-api-production.up.railway.app/docs).

O ponto central do projeto é o **cache**: a LL2 permite só **15 requisições por hora** por IP, então a API foi desenhada para quase nunca depender dela em tempo real.

## Sumário

- [Como rodar](#como-rodar)
- [Variáveis de ambiente](#variáveis-de-ambiente)
- [Endpoints](#endpoints)
- [Arquitetura](#arquitetura)
- [Decisões técnicas](#decisões-técnicas)
- [Testes e qualidade](#testes-e-qualidade)
- [Deploy](#deploy)

## Como rodar

Pré-requisitos: **Node 24** (veja `.nvmrc`) e, opcionalmente, **Docker**.

### Tudo com Docker (API + Redis)

```bash
docker compose up --build
```

A API sobe em `http://localhost:3333`.

### Localmente (modo dev)

```bash
cp .env.example .env
npm install
docker compose up -d redis   # opcional: sem Redis a API usa cache em memória
npm run dev
```

> Durante o desenvolvimento, aponte `LL2_BASE_URL` para `https://lldev.thespacedevs.com/2.3.0`. É o ambiente de dev da LL2, sem rate limit (os dados podem estar desatualizados).

### Scripts

| Script                  | O que faz                                                               |
| ----------------------- | ----------------------------------------------------------------------- |
| `npm run dev`           | Sobe em modo watch com `tsx`                                            |
| `npm run build`         | Compila para `dist/`                                                    |
| `npm start`             | Roda o build compilado                                                  |
| `npm run sync`          | Roda uma vez o cron de sincronização com a LL2 (precisa de `REDIS_URL`) |
| `npm test`              | Roda os testes (Vitest)                                                 |
| `npm run test:coverage` | Testes com relatório de cobertura                                       |
| `npm run lint`          | ESLint                                                                  |
| `npm run typecheck`     | Checa tipos sem gerar arquivos                                          |
| `npm run format`        | Prettier                                                                |

## Variáveis de ambiente

Validadas com **zod** na inicialização: se algo estiver errado, a API nem sobe e mostra o erro.

| Variável                    | Padrão                              | Descrição                                                                  |
| --------------------------- | ----------------------------------- | -------------------------------------------------------------------------- |
| `PORT`                      | `3333`                              | Porta HTTP                                                                 |
| `NODE_ENV`                  | `development`                       | `development`, `test` ou `production`                                      |
| `LOG_LEVEL`                 | `info`                              | Nível de log do pino                                                       |
| `CORS_ORIGIN`               | `*`                                 | Origens liberadas, separadas por vírgula                                   |
| `LL2_BASE_URL`              | `https://ll.thespacedevs.com/2.3.0` | URL base da Launch Library 2                                               |
| `LL2_TIMEOUT_MS`            | `15000`                             | Timeout das chamadas à LL2                                                 |
| `LL2_MAX_REQUESTS_PER_HOUR` | `14`                                | Teto local de chamadas à LL2 (o limite real é 15)                          |
| `LL2_MAX_CONCURRENCY`       | `2`                                 | Chamadas simultâneas à LL2                                                 |
| `LL2_MAX_QUEUED`            | `4`                                 | Chamadas que esperam na fila; além disso, responde 503                     |
| `LL2_SYNC_TIMEOUT_MS`       | `30000`                             | Cron: timeout das chamadas à LL2                                           |
| `SYNC_MAX_CALLS_PER_RUN`    | `4`                                 | Cron: teto de chamadas à LL2 por execução                                  |
| `SYNC_RESERVED_FOR_API`     | `4`                                 | Cron: chamadas por hora deixadas para a API                                |
| `SYNC_INTERVAL_MINUTES`     | `15`                                | Cron: intervalo entre execuções (igual ao agendamento no Railway)          |
| `REDIS_URL`                 | _(vazio)_                           | Opcional na API (sem ele, o cache fica só em memória); obrigatório no cron |

## Endpoints

> Documentação interativa (Swagger UI) em **`/docs`** e especificação OpenAPI 3.1 em **`/docs/openapi.json`**.

### `GET /launches/upcoming?page=1` e `GET /launches/past?page=1`

Lista paginada, **20 itens por página**, `page` de 1 a 10.

```json
{
  "data": [
    {
      "id": "8fca9e92-5fe8-405e-8713-a4c9ccff9c95",
      "name": "Falcon 9 Block 5 | NROL-53",
      "date": "2026-12-11T14:00:00Z",
      "datePrecision": "Minute",
      "window": { "start": "2026-12-11T14:00:00Z", "end": "2026-12-11T15:20:00Z" },
      "status": { "abbrev": "Go", "name": "Go for Launch" },
      "rocket": "Falcon 9 Block 5",
      "mission": {
        "name": "NROL-53",
        "description": "...",
        "type": "Government/Top Secret",
        "orbit": "Unknown"
      },
      "launchpad": { "name": "Space Launch Complex 4E", "location": "Vandenberg SFB, CA, USA" },
      "image": { "url": "https://...", "thumbnail": "https://..." },
      "webcastLive": true,
      "failReason": null
    }
  ],
  "meta": {
    "page": 1,
    "pageSize": 20,
    "total": 137,
    "hasMore": true,
    "cachedAt": "2026-12-11T13:45:00.000Z",
    "stale": false
  }
}
```

- `hasMore` controla o botão "ver mais" no front.
- `stale: true` indica que o dado passou do tempo de frescor e está sendo atualizado em segundo plano (ou que a LL2 está indisponível).
- O "próximo lançamento" é o primeiro item de `upcoming`, e o "último lançamento" é o primeiro de `past`.

### `GET /launches/:id`

Detalhe de um lançamento: o resumo acima, mais `webcasts`, `links`, `timeline`, `patch`, `booster` (serial, nº do voo, reuso, pouso) e `rocketSpecs`.

```json
{
  "data": {
    "id": "8fca9e92-5fe8-405e-8713-a4c9ccff9c95",
    "name": "Falcon 9 Block 5 | NROL-53",
    "webcasts": [
      {
        "title": "...",
        "url": "https://www.youtube.com/watch?v=...",
        "type": "Official Webcast",
        "publisher": "SpaceX",
        "live": true,
        "startTime": "..."
      }
    ],
    "links": [
      { "title": "...", "url": "https://www.spacex.com/launches/...", "type": "Official Page" }
    ],
    "timeline": [{ "relativeTime": "-PT38M", "event": "GO for Prop Load", "description": "..." }],
    "patch": { "name": "NROL-53", "imageUrl": "https://..." },
    "booster": {
      "serial": "B1097",
      "flightNumber": 15,
      "reused": true,
      "landing": { "attempt": true, "success": null, "type": "RTLS", "location": "LZ-4" }
    },
    "rocketSpecs": {
      "lengthM": 70,
      "diameterM": 3.65,
      "launchMassT": 549,
      "thrustKN": 7607,
      "leoCapacityKg": 22800,
      "gtoCapacityKg": 8300,
      "reusable": true,
      "description": "..."
    },
    "updates": [{ "comment": "Liftoff.", "createdAt": "...", "url": null }]
  },
  "meta": { "cachedAt": "...", "stale": false }
}
```

### `GET /health`

`{ "status": "ok", "uptime": 42, "timestamp": "..." }`

### Erros

Todos os erros seguem o mesmo formato, com o `requestId` (também no header `X-Request-Id`) para cruzar com o log:

```json
{
  "error": {
    "code": "NOT_FOUND",
    "message": "Lançamento não encontrado",
    "requestId": "611888d6-..."
  }
}
```

O `code` é estável e é por ele que o cliente decide o que mostrar; a `message` é só texto para humanos.

| Status | `code`                  | Quando                                                      |
| ------ | ----------------------- | ----------------------------------------------------------- |
| 400    | `VALIDATION_ERROR`      | `page` ou `id` inválidos (com `details` do zod)             |
| 404    | `NOT_FOUND`             | Lançamento inexistente ou que não é da SpaceX               |
| 404    | `ROUTE_NOT_FOUND`       | Rota inexistente                                            |
| 502    | `UPSTREAM_ERROR`        | A LL2 falhou e não há nada em cache                         |
| 503    | `UPSTREAM_RATE_LIMITED` | Sem chamadas disponíveis e nada em cache, com `Retry-After` |
| 500    | `INTERNAL_ERROR`        | Erro inesperado (detalhes só no log)                        |

## Arquitetura

Arquitetura em camadas, com injeção de dependências manual (o `container.ts` é o único lugar que monta as implementações concretas, usado pela API e pelo cron):

```
routes → controller → service → cache (Redis | memória)
                              ↘ client da LL2 (axios) → mapper → DTO

cron (jobs/) ────────→ service.refreshPage → mesmo cache e mesmo orçamento
```

```
src/
  config/        env validado com zod
  routes/        definição das rotas
  controllers/   validação de entrada (zod) e resposta HTTP
  services/      regra de negócio: cache, SWR, paginação, detalhe
  clients/       LaunchLibraryClient (axios), schemas zod da LL2, orçamento de chamadas
  cache/         CacheProvider (interface), MemoryCache, RedisCache, FallbackCache, conexão Redis sob demanda
  mappers/       LL2 → DTOs da API
  dtos/          contrato com o front
  docs/          especificação OpenAPI (servida em /docs)
  errors/        códigos de erro, AppError, NotFoundError, erros da LL2
  middlewares/   request logger (pino-http) e error handler
  jobs/          cron de sincronização: plano, execução e trava no Redis
  lib/           logger (pino) e limitador de concorrência
  container.ts   composição das dependências (API e cron)
  app.ts         monta o Express (recebe as dependências)
  server.ts      listen + graceful shutdown
```

## Decisões técnicas

**Cache em duas camadas, com fallback.** O `CacheProvider` é uma interface. O `FallbackCache` usa o Redis como principal e a memória como reserva: toda escrita vai para os dois, e toda leitura do Redis é copiada para a memória. Se o Redis cair, a API continua respondendo. Sem `REDIS_URL`, roda só com memória. O cliente do Redis é configurado para falhar rápido (500 ms, sem fila offline).

**Stale-while-revalidate.** Cada entrada guarda `{ data, fetchedAt, freshUntil }`, com dois TTLs:

- **lógico (frescor):** quando o dado deve ser atualizado;
- **físico (7 dias, no Redis):** até quando ele pode ser servido como reserva.

Com o dado vencido, a resposta sai na hora com o valor antigo e a atualização roda em segundo plano. Se a LL2 falhar ou responder 429, o dado antigo continua valendo. O usuário só vê erro se nunca houve dado em cache.

**TTL por tipo de página**, pensado nas 15 req/h:

| Página            | Frescor | Motivo                                        |
| ----------------- | ------- | --------------------------------------------- |
| upcoming, pág. 1  | 15 min  | Datas e status mudam com frequência (4 req/h) |
| past, pág. 1      | 30 min  | Só muda quando há lançamento (2 req/h)        |
| upcoming, pág. 2+ | 3 h     | Muda pouco (o cron mantém em dia)             |
| past, pág. 2+     | 24 h    | Histórico                                     |

**Cron de sincronização.** Um serviço separado (`src/jobs/sync-launches.ts`) roda a cada 15 min, renova as páginas que vão vencer antes da próxima execução e busca as que faltam, em ordem de prioridade (página 1 de upcoming e de past primeiro). Assim quase toda requisição sai do cache e a API raramente espera a LL2. Ele faz no máximo 4 chamadas por execução, usa timeout de 30 s (ninguém está esperando a resposta) e uma trava no Redis impede duas execuções ao mesmo tempo.

**Orçamento de chamadas compartilhado.** Um `RequestBudget` (janela deslizante de 1 hora) limita as chamadas à LL2 a 14 por hora. Com Redis, a contagem fica num sorted set atualizado por scripts Lua, então API e cron dividem o mesmo limite; o cron para em 10/h, deixando 4 para a API. Se o orçamento estourar, ou se a LL2 responder 429, o client para de chamar (respeitando o `Retry-After`) e o service serve o cache. É melhor recusar localmente do que tomar 429.

**Limite de chamadas simultâneas.** No `mode=detailed`, várias páginas pedidas em paralelo dividem a banda e todas ficam lentas (foi assim que uma passou dos 15 s de timeout). Por isso cada processo faz no máximo 2 chamadas à LL2 ao mesmo tempo, com fila de 4; acima disso responde 503 na hora, em vez de deixar a requisição pendurada.

**Deduplicação de chamadas simultâneas.** Se várias requisições chegam com o cache vazio, só uma chama a LL2 e as outras aguardam a mesma promise. Isso evita queimar o orçamento num pico de acesso.

**`mode=detailed` e detalhe sem chamada extra.** As listas são buscadas no modo detalhado. Ao cachear uma página, cada lançamento também é salvo em `launch:{id}`, então o `GET /launches/:id` sai do cache. Se o id não está em cache (por exemplo, um link direto para um item da página 3 após um restart), a API busca o detalhe na LL2 (1 chamada) e guarda. Um id inexistente fica 10 minutos num cache de 404.

**Paginação sob demanda.** `?page=N` vira `offset=(N-1)*20` na LL2, com até 10 páginas. Cada página é cacheada separadamente. Uma página além do total (que vem na página 1 em cache) responde vazia sem chamar a LL2. A alternativa, buscar 100 itens de uma vez e paginar localmente, foi descartada porque no `mode=detailed` isso dá cerca de 4 MB e de 10 a 15 s por chamada.

**DTO próprio.** O front não depende do formato da LL2. O mapper normaliza o que vem "sujo": `failreason: ""` vira `null`, e o serial `"Unknown F9"` de placeholder também vira `null`.

**Validação da LL2 com zod, item a item.** Só os campos usados são validados. Um lançamento com formato inesperado é descartado com um aviso no log, sem derrubar a lista.

**Filtro por `lsp__id=121`** em vez do nome "SpaceX", porque o id é mais estável.

**Express 5** encaminha os erros de handlers `async` para o error handler sem precisar de wrappers. **axios** foi escolhido como client HTTP pela familiaridade, com instância própria, `baseURL` e timeout.

**Observabilidade e segurança.** Logs JSON com **pino** (pino-pretty em dev), um `X-Request-Id` por requisição, **helmet** e **CORS** configurável.

**Atenção no front:** um lançamento em andamento ("In Flight") pode aparecer ao mesmo tempo em `upcoming` e em `past`, e a paginação por offset pode "andar" entre uma página e outra. Ao concatenar páginas, deduplique por `id`.

## Testes e qualidade

- **Vitest**, com 99 testes:
  - **unitários:** mapper (inclusive contra respostas reais da LL2 salvas em `tests/fixtures`), caches, orçamento, fila de chamadas, client (HTTP mockado com **nock**) e service;
  - **de rota:** com **supertest**;
  - **com Redis real:** o orçamento compartilhado usa scripts Lua, então é testado contra um Redis de verdade. Esses testes só rodam com `REDIS_TEST_URL` (no CI, com um Redis descartável). Localmente: `docker run --rm -d -p 6380:6379 redis:7-alpine` e `REDIS_TEST_URL=redis://localhost:6380 npm test`;
  - **da documentação:** a spec OpenAPI é validada com o swagger-parser e precisa cobrir todas as rotas.
- O service recebe um client falso por injeção de dependência, sem mock de módulo.
- **CI no GitHub Actions** a cada push: lint, typecheck, format, testes e build.
- TypeScript estrito (`strict` + `noUncheckedIndexedAccess`), ESLint (typescript-eslint strict) e Prettier.

## Deploy

No **Railway**, configurado por Infrastructure as Code em `.railway/railway.ts`: build pelo `Dockerfile`,
healthcheck em `/health` antes de colocar a versão nova no ar, reinício automático se o processo cair e
**App Sleeping** (a API dorme após ~10 min sem tráfego e acorda na próxima requisição; o cache continua no Redis,
que fica sempre ligado). O Redis é o do próprio Railway, no mesmo projeto.

O cron é um segundo serviço, `spacex-launches-sync`, com a mesma imagem: roda `node dist/jobs/sync-launches.js` a cada 15 min (`cronSchedule: */15 * * * *`, em UTC), grava no Redis e encerra. Não tem healthcheck nem reinício automático: se uma execução falhar, a seguinte tenta de novo.

Para a API conseguir dormir, ela não pode mandar nada para fora durante a ociosidade, e uma conexão
aberta com o Redis manda um keepalive TCP a cada 30 s. Por isso o `RedisCache` conecta sob demanda e
fecha a conexão após 2 min sem uso; na próxima requisição ele reconecta (poucos ms na rede privada).

O push na `main` faz o deploy do código, e o CI aplica o `.railway/railway.ts` quando ele muda. Para conferir antes:

```bash
railway config plan    # mostra o que vai mudar no Railway
```

As variáveis não são gerenciadas pelo IaC (`variables.managed: false`); ficam no painel ou no `railway variables`.

| Variável no Railway | Valor                                                                    |
| ------------------- | ------------------------------------------------------------------------ |
| `NODE_ENV`          | `production`                                                             |
| `REDIS_URL`         | `${{Redis.REDIS_URL}}` (referência ao serviço Redis, sem copiar a senha) |
| `CORS_ORIGIN`       | `https://spacex-launches-web-alpha.vercel.app`                           |
| `LOG_LEVEL`         | `info`                                                                   |

No `spacex-launches-sync`, só `NODE_ENV=production` e `REDIS_URL=${{Redis.REDIS_URL}}`; o resto usa os padrões.

O `PORT` é injetado pelo Railway. O cliente Redis usa `family: 0` porque a rede privada do Railway
(`redis.railway.internal`) pode responder só em IPv6, e o ioredis tenta só IPv4 por padrão.
