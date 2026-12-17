import { defineRailway, github, project, service } from 'railway/iac';
// This repository manages only its own resources in the environment. Other
// repositories export their own partial name.
// See https://docs.railway.com/infrastructure-as-code#multi-repo-projects
export const partial = 'spacex-launches-api';
export default defineRailway(() => {
  // A API e o cron saem da mesma imagem; só muda o comando que roda.
  const source = github('isaiasluc/spacex-launches-api', { branch: 'main', checkSuites: false });
  const build = {
    buildEnvironment: 'V3',
    builder: 'DOCKERFILE',
    dockerfilePath: 'Dockerfile',
  } as const;

  const spacexLaunchesApi = service('spacex-launches-api', {
    source,
    build,
    healthcheck: '/health',
    healthcheckTimeout: 60,
    replicas: { sfo: 1 },
    deploy: {
      // Reinicia sozinho se o processo cair (vinha do railway.json). ON_FAILURE já é o padrão do
      // Railway e fica gravado como null; declarar o tipo deixaria o plan sempre com uma diferença.
      restartPolicyMaxRetries: 5,
      // App Sleeping: desliga o container depois de ~10 min sem tráfego e religa na próxima requisição.
      // O cache sobrevive no Redis, que continua sempre ligado. Para a API conseguir dormir, o
      // RedisCache fecha a conexão ociosa (o keepalive TCP contaria como tráfego de saída).
      sleepApplication: true,
    },
  });

  // Cron que mantém as páginas da LL2 frescas no Redis, para a API quase não precisar chamar a LL2.
  // Roda, grava e encerra; não serve HTTP, por isso não tem healthcheck nem domínio.
  // Variáveis (configuradas no painel, porque variables.managed é false): REDIS_URL e NODE_ENV,
  // as mesmas da API. Ver docs/decisoes-sync-ll2.md.
  const spacexLaunchesSync = service('spacex-launches-sync', {
    source,
    build,
    replicas: { sfo: 1 },
    deploy: {
      startCommand: 'node dist/jobs/sync-launches.js',
      // Horário em UTC. Precisa bater com SYNC_INTERVAL_MINUTES (padrão 15).
      cronSchedule: '*/15 * * * *',
      // Se uma execução falhar, a próxima (em 15 min) tenta de novo. Reiniciar na hora gastaria
      // chamadas da LL2 de novo sem necessidade.
      restartPolicyType: 'NEVER',
    },
  });

  return project('spacex-ll2', {
    variables: { managed: false },
    resources: [spacexLaunchesApi, spacexLaunchesSync],
  });
});
