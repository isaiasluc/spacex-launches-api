import { defineRailway, github, project, service } from 'railway/iac';
// This repository manages only its own resources in the environment. Other
// repositories export their own partial name.
// See https://docs.railway.com/infrastructure-as-code#multi-repo-projects
export const partial = 'spacex-launches-api';
export default defineRailway(() => {
  const spacexLaunchesApi = service('spacex-launches-api', {
    source: github('isaiasluc/spacex-launches-api', { branch: 'main', checkSuites: false }),
    build: { buildEnvironment: 'V3', builder: 'DOCKERFILE', dockerfilePath: 'Dockerfile' },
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

  return project('spacex-ll2', {
    variables: { managed: false },
    resources: [spacexLaunchesApi],
  });
});
