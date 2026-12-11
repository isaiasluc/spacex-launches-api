import { z } from 'zod';

/**
 * Schemas da Launch Library 2 (mode=detailed).
 * Validamos só os campos que o mapper usa. O zod descarta o resto.
 * Campos que já vimos vir null (ou que podem não vir) usam .nullish().
 */

const namedSchema = z.object({ name: z.string() });

const ll2LandingSchema = z.object({
  attempt: z.boolean().nullish(),
  success: z.boolean().nullish(),
  type: z.object({ abbrev: z.string(), name: z.string() }).nullish(),
  landing_location: z.object({ abbrev: z.string().nullish(), name: z.string() }).nullish(),
});

const ll2LauncherStageSchema = z.object({
  reused: z.boolean().nullish(),
  launcher_flight_number: z.number().nullish(),
  launcher: z.object({ serial_number: z.string().nullish() }).nullish(),
  landing: ll2LandingSchema.nullish(),
});

const ll2RocketConfigurationSchema = z.object({
  name: z.string(),
  full_name: z.string().nullish(),
  description: z.string().nullish(),
  reusable: z.boolean().nullish(),
  length: z.number().nullish(),
  diameter: z.number().nullish(),
  launch_mass: z.number().nullish(),
  to_thrust: z.number().nullish(),
  leo_capacity: z.number().nullish(),
  gto_capacity: z.number().nullish(),
});

const ll2LinkSchema = z.object({
  title: z.string().nullish(),
  url: z.string(),
  publisher: z.string().nullish(),
  type: namedSchema.nullish(),
  live: z.boolean().nullish(),
  start_time: z.string().nullish(),
});

export const ll2LaunchSchema = z.object({
  id: z.string(),
  name: z.string(),
  net: z.string(),
  net_precision: namedSchema.nullish(),
  window_start: z.string().nullish(),
  window_end: z.string().nullish(),
  status: z.object({ name: z.string(), abbrev: z.string() }),
  launch_service_provider: z.object({ id: z.number() }).nullish(),
  failreason: z.string().nullish(),
  webcast_live: z.boolean().nullish(),
  image: z.object({ image_url: z.string(), thumbnail_url: z.string().nullish() }).nullish(),
  rocket: z.object({
    configuration: ll2RocketConfigurationSchema,
    launcher_stage: z.array(ll2LauncherStageSchema).nullish(),
  }),
  mission: z
    .object({
      name: z.string(),
      description: z.string().nullish(),
      type: z.string().nullish(),
      orbit: z.object({ name: z.string(), abbrev: z.string().nullish() }).nullish(),
    })
    .nullish(),
  pad: z.object({
    name: z.string(),
    location: namedSchema.nullish(),
  }),
  vid_urls: z.array(ll2LinkSchema).nullish(),
  info_urls: z.array(ll2LinkSchema).nullish(),
  timeline: z
    .array(
      z.object({
        type: z.object({ abbrev: z.string(), description: z.string().nullish() }),
        relative_time: z.string().nullish(),
      }),
    )
    .nullish(),
  mission_patches: z.array(z.object({ name: z.string(), image_url: z.string() })).nullish(),
  updates: z
    .array(
      z.object({
        comment: z.string(),
        created_on: z.string(),
        info_url: z.string().nullish(),
      }),
    )
    .nullish(),
});

/** Envelope paginado. Os itens são validados um a um no client. */
export const ll2PaginatedSchema = z.object({
  count: z.number(),
  results: z.array(z.unknown()),
});

export type LL2Launch = z.infer<typeof ll2LaunchSchema>;
