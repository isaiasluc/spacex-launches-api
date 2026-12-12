import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    // Logs desligados nos testes; NODE_ENV=test evita o pino-pretty.
    // Proxies zerados para o axios não desviar as chamadas que o nock intercepta.
    env: {
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
      HTTP_PROXY: '',
      HTTPS_PROXY: '',
      http_proxy: '',
      https_proxy: '',
    },
    restoreMocks: true,
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/server.ts'],
    },
  },
});
