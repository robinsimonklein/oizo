import { z } from 'zod';
import { MODEL_TIERS } from './model';
import type { Translate } from './locale';

const DEFAULT_PORTS: Record<string, string> = { 'mqtt:': '1883', 'mqtts:': '8883', 'ws:': '80', 'wss:': '443' };

/**
 * True when two broker addresses lead to the same broker (protocol, host and port). The saved password is only ever
 * presented to the broker it was saved for.
 */
export const sameBroker = (a: string, b: string) => {
  try {
    const [first, second] = [new URL(a), new URL(b)];
    const port = (url: URL) => url.port || DEFAULT_PORTS[url.protocol] || '';
    return (
      first.protocol === second.protocol &&
      first.hostname.toLowerCase() === second.hostname.toLowerCase() &&
      port(first) === port(second)
    );
  } catch {
    return false;
  }
};

/** Below this, the species suggested by the model is not kept. */
export const MIN_SPECIES_SCORE = 0.4;
/** Below this, it is shown as "to review". */
export const SURE_SPECIES_SCORE = 0.7;
/** Beyond this absence, in seconds, a returning bird opens a new visit. */
export const VISIT_GAP_SECONDS = 60;
/** How the gap between two visits is chosen: computed for each site from its detections, or the one set by hand. */
export const VISIT_GAP_MODES = ['auto', 'manual'] as const;
export type VisitGapMode = (typeof VISIT_GAP_MODES)[number];

/**
 * Settings editable in the administration. As long as a setting has not been saved, it equals the corresponding
 * environment variable, otherwise its default value. Messages are in the language of `t`.
 */
export const settingsSchemas = (t: Translate) => {
  const url = z.union([z.literal(''), z.url({ protocol: /^https?$/, error: t('validation.httpUrl') })]);
  const brokerUrl = z.union([z.literal(''), z.url({ protocol: /^(mqtts?|wss?)$/, error: t('validation.mqttUrl') })]);
  const score = z.number().min(0).max(1);

  const fields = z.object({
    frigateUrl: url,
    mqttUrl: brokerUrl,
    mqttUsername: z.string().max(200),
    mqttPassword: z.string().max(200),
    // No MQTT wildcard: the prefix names Frigate's own topics.
    mqttTopicPrefix: z
      .string()
      .trim()
      .min(1, t('validation.topicPrefix'))
      .max(100)
      .regex(/^[^+#]+$/, t('validation.topicPrefixWildcard')),
    /** The identification model (see `MODEL_TIERS`). */
    identificationModel: z.enum(MODEL_TIERS),
    /** Read-only Frigate: nothing is written back to it (sub-labels) and no push notification is sent. */
    frigateReadOnly: z.boolean(),
    minSpeciesScore: score,
    sureSpeciesScore: score,
    /** `auto`: each site's computed gap, this one while a site has none. `manual`: this one everywhere. */
    visitGapMode: z.enum(VISIT_GAP_MODES),
    visitGapSeconds: z.number().int().min(10).max(3600),
    /** Visits kept, in days. 0: forever. */
    retentionDays: z.number().int().min(0).max(36_500),
    /** Copies each visit's video into the application (images are always copied). */
    saveClips: z.boolean(),
    /** Videos kept, in days, except those of favorites and confirmed visits. 0: forever. */
    clipRetentionDays: z.number().int().min(0).max(36_500),
    /** Web Push (VAPID) notification contact: `mailto:` or https address, which push services can reach. */
    pushContact: z.union([
      z.email().transform(value => `mailto:${value}`),
      z.string().regex(/^(mailto:[^@\s]+@[^@\s]+|https:\/\/\S+)$/, t('validation.pushContact')),
    ]),
  });

  const ordered = (settings: { minSpeciesScore: number; sureSpeciesScore: number }) =>
    settings.minSpeciesScore <= settings.sureSpeciesScore;
  const orderedError = { message: t('validation.aboveMinimum'), path: ['sureSpeciesScore'] };

  return {
    fields,
    settingsSchema: fields.refine(ordered, orderedError),
    settingsUpdateSchema: fields.extend({ mqttPassword: z.string().max(200).optional() }).refine(ordered, orderedError),
  };
};

type SettingsSchemas = ReturnType<typeof settingsSchemas>;

export type Settings = z.infer<SettingsSchemas['settingsSchema']>;

/**
 * What the administration sees: the password does not come out. When sending, an absent password stays unchanged, an
 * empty string erases it.
 */
export type PublicSettings = Omit<Settings, 'mqttPassword'> & {
  mqttPasswordSet: boolean;
  /** Read-only mode forced by the environment (`OIZO_FRIGATE_READ_ONLY`): it cannot be turned off here. */
  frigateReadOnlyLocked: boolean;
};

export type SettingsUpdate = z.infer<SettingsSchemas['settingsUpdateSchema']>;
