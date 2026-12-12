import { vi } from 'vitest';
import { ll2LaunchSchema } from '../../src/clients/launch-library/ll2.schemas';
import type { LL2Page } from '../../src/clients/launch-library/launch-library.client';
import type { LaunchDataSource } from '../../src/services/launch.service';
import { makeLL2Launch } from './ll2-launch.factory';

export function makePage(count = 1, total = count): LL2Page {
  return {
    total,
    launches: Array.from({ length: count }, () => ll2LaunchSchema.parse(makeLL2Launch())),
  };
}

/** Client falso: cada método é um vi.fn() que os testes configuram. */
export function createFakeDataSource() {
  return {
    getUpcoming: vi.fn<LaunchDataSource['getUpcoming']>().mockResolvedValue(makePage()),
    getPast: vi.fn<LaunchDataSource['getPast']>().mockResolvedValue(makePage()),
    getById: vi.fn<LaunchDataSource['getById']>().mockResolvedValue(null),
  } satisfies LaunchDataSource;
}
