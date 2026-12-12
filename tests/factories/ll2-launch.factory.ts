import { randomUUID } from 'node:crypto';

/**
 * Monta um lançamento no formato da LL2 (mode=detailed) só com os campos que usamos.
 * Os testes sobrescrevem o que for relevante para cada caso.
 */
export function makeLL2Launch(overrides: Record<string, unknown> = {}) {
  return {
    id: randomUUID(),
    name: 'Falcon 9 Block 5 | Test Mission',
    net: '2026-12-20T10:00:00Z',
    net_precision: { name: 'Minute' },
    window_start: '2026-12-20T10:00:00Z',
    window_end: '2026-12-20T12:00:00Z',
    status: { name: 'Go for Launch', abbrev: 'Go' },
    launch_service_provider: { id: 121 },
    failreason: '',
    webcast_live: false,
    image: { image_url: 'https://img.test/full.jpg', thumbnail_url: 'https://img.test/thumb.jpg' },
    rocket: {
      configuration: { name: 'Falcon 9', full_name: 'Falcon 9 Block 5', reusable: true },
      launcher_stage: [
        {
          reused: true,
          launcher_flight_number: 10,
          launcher: { serial_number: 'B1090' },
          landing: {
            attempt: true,
            success: null,
            type: { abbrev: 'ASDS', name: 'Autonomous Spaceport Drone Ship' },
            landing_location: { abbrev: 'OCISLY', name: 'Of Course I Still Love You' },
          },
        },
      ],
    },
    mission: {
      name: 'Test Mission',
      description: 'Descrição',
      type: 'Communications',
      orbit: { name: 'Low Earth Orbit', abbrev: 'LEO' },
    },
    pad: { name: 'SLC-40', location: { name: 'Cape Canaveral, FL, USA' } },
    vid_urls: [],
    info_urls: [],
    timeline: [],
    mission_patches: [],
    updates: [],
    ...overrides,
  };
}

export function makeLL2Page(results: unknown[], count = results.length) {
  return { count, next: null, previous: null, results };
}
