/** Contrato da nossa API com o front. Não depende do formato da LL2. */

export interface LaunchSummaryDTO {
  id: string;
  name: string;
  /** Data prevista (NET), ISO 8601 em UTC. */
  date: string;
  /** "Minute", "Hour", "Day", "Month"... O front decide se mostra a hora. */
  datePrecision: string | null;
  window: { start: string | null; end: string | null };
  status: { abbrev: string; name: string };
  rocket: string;
  mission: {
    name: string;
    description: string | null;
    type: string | null;
    orbit: string | null;
  } | null;
  launchpad: { name: string; location: string | null };
  image: { url: string; thumbnail: string | null } | null;
  webcastLive: boolean;
  failReason: string | null;
}

export interface LaunchLinkDTO {
  title: string | null;
  url: string;
  type: string | null;
}

export interface WebcastDTO extends LaunchLinkDTO {
  publisher: string | null;
  live: boolean;
  startTime: string | null;
}

export interface LaunchDetailDTO extends LaunchSummaryDTO {
  webcasts: WebcastDTO[];
  links: LaunchLinkDTO[];
  /** relativeTime é duração ISO 8601 relativa ao T-0, ex.: "-PT38M". */
  timeline: { relativeTime: string | null; event: string; description: string | null }[];
  patch: { name: string; imageUrl: string } | null;
  booster: {
    serial: string | null;
    flightNumber: number | null;
    reused: boolean | null;
    landing: {
      attempt: boolean | null;
      success: boolean | null;
      type: string | null;
      location: string | null;
    } | null;
  } | null;
  rocketSpecs: {
    description: string | null;
    reusable: boolean | null;
    lengthM: number | null;
    diameterM: number | null;
    launchMassT: number | null;
    thrustKN: number | null;
    leoCapacityKg: number | null;
    gtoCapacityKg: number | null;
  };
  updates: { comment: string; createdAt: string; url: string | null }[];
}

/** Informação de cache que vai no meta das respostas. */
export interface CacheMetaDTO {
  /** Quando o dado foi buscado na LL2. */
  cachedAt: string;
  /** true quando o dado passou do TTL e está sendo revalidado (ou a LL2 está indisponível). */
  stale: boolean;
}
