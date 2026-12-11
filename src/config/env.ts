import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3333),
  LL2_BASE_URL: z.url().default('https://ll.thespacedevs.com/2.3.0'),
  LL2_TIMEOUT_MS: z.coerce.number().int().positive().default(15_000),
});

export type Env = z.infer<typeof envSchema>;

function loadEnv(): Env {
  const parsed = envSchema.safeParse(process.env);

  if (!parsed.success) {
    console.error(`Variáveis de ambiente inválidas:\n${z.prettifyError(parsed.error)}`);
    process.exit(1);
  }

  return parsed.data;
}

export const env = loadEnv();
