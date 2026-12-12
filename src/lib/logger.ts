import { pino } from 'pino';
import { env } from '../config/env';

/**
 * Logger estruturado (JSON). Em produção sai uma linha JSON por evento, pronta para
 * ferramentas de log; em dev o pino-pretty deixa legível no terminal.
 */
export const logger = pino({
  level: env.LOG_LEVEL,
  transport:
    env.NODE_ENV === 'development'
      ? {
          target: 'pino-pretty',
          options: { translateTime: 'SYS:HH:MM:ss', ignore: 'pid,hostname' },
        }
      : undefined,
});
