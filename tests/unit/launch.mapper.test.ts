import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ll2LaunchSchema, ll2PaginatedSchema } from '../../src/clients/launch-library/ll2.schemas';
import { toLaunchDetail, toLaunchSummary } from '../../src/mappers/launch.mapper';
import { makeLL2Launch } from '../factories/ll2-launch.factory';

const parse = (raw: unknown) => ll2LaunchSchema.parse(raw);

function loadFixture(name: string) {
  const raw: unknown = JSON.parse(readFileSync(join(__dirname, '../fixtures', name), 'utf8'));
  return ll2PaginatedSchema.parse(raw).results;
}

describe('launch mapper', () => {
  it('mapeia o resumo a partir dos campos da LL2', () => {
    const launch = parse(makeLL2Launch({ id: '8fca9e92-5fe8-405e-8713-a4c9ccff9c95' }));

    expect(toLaunchSummary(launch)).toEqual({
      id: '8fca9e92-5fe8-405e-8713-a4c9ccff9c95',
      name: 'Falcon 9 Block 5 | Test Mission',
      date: '2026-12-20T10:00:00Z',
      datePrecision: 'Minute',
      window: { start: '2026-12-20T10:00:00Z', end: '2026-12-20T12:00:00Z' },
      status: { abbrev: 'Go', name: 'Go for Launch' },
      rocket: 'Falcon 9 Block 5',
      mission: {
        name: 'Test Mission',
        description: 'Descrição',
        type: 'Communications',
        orbit: 'Low Earth Orbit',
      },
      launchpad: { name: 'SLC-40', location: 'Cape Canaveral, FL, USA' },
      image: { url: 'https://img.test/full.jpg', thumbnail: 'https://img.test/thumb.jpg' },
      webcastLive: false,
      failReason: null,
    });
  });

  it('converte failreason vazio em null e mantém o texto quando existe', () => {
    expect(toLaunchSummary(parse(makeLL2Launch({ failreason: '' }))).failReason).toBeNull();
    expect(toLaunchSummary(parse(makeLL2Launch({ failreason: 'Engine' }))).failReason).toBe(
      'Engine',
    );
  });

  it('aceita missão, imagem e precisão ausentes', () => {
    const summary = toLaunchSummary(
      parse(makeLL2Launch({ mission: null, image: null, net_precision: null })),
    );

    expect(summary.mission).toBeNull();
    expect(summary.image).toBeNull();
    expect(summary.datePrecision).toBeNull();
  });

  it('converte o serial "Unknown F9" de placeholder em null', () => {
    const raw = makeLL2Launch({
      rocket: {
        configuration: { name: 'Falcon 9' },
        launcher_stage: [{ launcher: { serial_number: 'Unknown F9' } }],
      },
    });

    expect(toLaunchDetail(parse(raw)).booster?.serial).toBeNull();
  });

  it('mapeia webcasts, links, timeline, patch e booster no detalhe', () => {
    const detail = toLaunchDetail(
      parse(
        makeLL2Launch({
          vid_urls: [
            {
              title: 'Webcast',
              url: 'https://youtube.test/1',
              publisher: 'SpaceX',
              type: { name: 'Official Webcast' },
              live: true,
              start_time: '2026-12-20T09:40:00Z',
            },
          ],
          info_urls: [
            { title: 'Página', url: 'https://spacex.test', type: { name: 'Official Page' } },
          ],
          timeline: [
            { type: { abbrev: 'Liftoff', description: 'Decolagem' }, relative_time: 'PT0S' },
          ],
          mission_patches: [{ name: 'Patch', image_url: 'https://img.test/patch.png' }],
        }),
      ),
    );

    expect(detail.webcasts).toEqual([
      {
        title: 'Webcast',
        url: 'https://youtube.test/1',
        type: 'Official Webcast',
        publisher: 'SpaceX',
        live: true,
        startTime: '2026-12-20T09:40:00Z',
      },
    ]);
    expect(detail.links).toEqual([
      { title: 'Página', url: 'https://spacex.test', type: 'Official Page' },
    ]);
    expect(detail.timeline).toEqual([
      { relativeTime: 'PT0S', event: 'Liftoff', description: 'Decolagem' },
    ]);
    expect(detail.patch).toEqual({ name: 'Patch', imageUrl: 'https://img.test/patch.png' });
    expect(detail.booster).toEqual({
      serial: 'B1090',
      flightNumber: 10,
      reused: true,
      landing: { attempt: true, success: null, type: 'ASDS', location: 'OCISLY' },
    });
  });

  describe.each(['ll2-upcoming-detailed.json', 'll2-previous-detailed.json'])(
    'com a fixture real %s',
    (fixture) => {
      const results = loadFixture(fixture);

      it('valida e mapeia todos os lançamentos', () => {
        expect(results.length).toBeGreaterThan(0);

        for (const raw of results) {
          const launch = parse(raw);
          const detail = toLaunchDetail(launch);

          expect(detail.id).toBe(launch.id);
          expect(detail.webcasts).toHaveLength(launch.vid_urls?.length ?? 0);
          expect(detail.booster?.serial ?? '').not.toMatch(/^unknown/i);
        }
      });
    },
  );
});
