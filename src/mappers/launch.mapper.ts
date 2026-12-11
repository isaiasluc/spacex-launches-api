import type { LL2Launch } from '../clients/launch-library/ll2.schemas';
import type { LaunchDetailDTO, LaunchSummaryDTO } from '../dtos/launch.dto';

export function toLaunchSummary(launch: LL2Launch): LaunchSummaryDTO {
  const { configuration } = launch.rocket;

  return {
    id: launch.id,
    name: launch.name,
    date: launch.net,
    datePrecision: launch.net_precision?.name ?? null,
    window: {
      start: launch.window_start ?? null,
      end: launch.window_end ?? null,
    },
    status: { abbrev: launch.status.abbrev, name: launch.status.name },
    rocket: configuration.full_name || configuration.name,
    mission: launch.mission
      ? {
          name: launch.mission.name,
          description: launch.mission.description ?? null,
          type: launch.mission.type ?? null,
          orbit: launch.mission.orbit?.name ?? null,
        }
      : null,
    launchpad: {
      name: launch.pad.name,
      location: launch.pad.location?.name ?? null,
    },
    image: launch.image
      ? { url: launch.image.image_url, thumbnail: launch.image.thumbnail_url ?? null }
      : null,
    webcastLive: launch.webcast_live ?? false,
    // A LL2 manda "" quando não houve falha.
    failReason: launch.failreason || null,
  };
}

export function toLaunchDetail(launch: LL2Launch): LaunchDetailDTO {
  const { configuration } = launch.rocket;
  // Falcon 9/Heavy: o primeiro estágio listado é o core (os laterais do Heavy vêm depois).
  const firstStage = launch.rocket.launcher_stage?.[0];
  const patch = launch.mission_patches?.[0];

  return {
    ...toLaunchSummary(launch),
    webcasts: (launch.vid_urls ?? []).map((video) => ({
      title: video.title ?? null,
      url: video.url,
      type: video.type?.name ?? null,
      publisher: video.publisher ?? null,
      live: video.live ?? false,
      startTime: video.start_time ?? null,
    })),
    links: (launch.info_urls ?? []).map((link) => ({
      title: link.title ?? null,
      url: link.url,
      type: link.type?.name ?? null,
    })),
    timeline: (launch.timeline ?? []).map((event) => ({
      relativeTime: event.relative_time ?? null,
      event: event.type.abbrev,
      description: event.type.description ?? null,
    })),
    patch: patch ? { name: patch.name, imageUrl: patch.image_url } : null,
    booster: firstStage
      ? {
          serial: normalizeSerial(firstStage.launcher?.serial_number),
          flightNumber: firstStage.launcher_flight_number ?? null,
          reused: firstStage.reused ?? null,
          landing: firstStage.landing
            ? {
                attempt: firstStage.landing.attempt ?? null,
                success: firstStage.landing.success ?? null,
                type: firstStage.landing.type?.abbrev ?? null,
                location:
                  firstStage.landing.landing_location?.abbrev ??
                  firstStage.landing.landing_location?.name ??
                  null,
              }
            : null,
        }
      : null,
    rocketSpecs: {
      description: configuration.description ?? null,
      reusable: configuration.reusable ?? null,
      lengthM: configuration.length ?? null,
      diameterM: configuration.diameter ?? null,
      launchMassT: configuration.launch_mass ?? null,
      thrustKN: configuration.to_thrust ?? null,
      leoCapacityKg: configuration.leo_capacity ?? null,
      gtoCapacityKg: configuration.gto_capacity ?? null,
    },
    updates: (launch.updates ?? []).map((update) => ({
      comment: update.comment,
      createdAt: update.created_on,
      url: update.info_url ?? null,
    })),
  };
}

/** Em lançamentos ainda sem booster definido a LL2 manda "Unknown F9" em vez de null. */
function normalizeSerial(serial: string | null | undefined): string | null {
  if (!serial || /^unknown/i.test(serial)) return null;
  return serial;
}
