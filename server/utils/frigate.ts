import { z } from 'zod';
import type { Translate } from '../../shared/utils/locale';
import type { FrigateCheck } from '../../shared/utils/status';
import { translator } from './i18n';

// `frigate/events` messages (https://docs.frigate.video/integrations/mqtt), reduced to the useful fields.
// Frigate only detects: the species identification is done in the application.
const eventMessageSchema = z.object({
  type: z.enum(['new', 'update', 'end']),
  after: z.object({
    id: z.string(),
    camera: z.string(),
    label: z.string(),
    top_score: z.number().nullish(),
    false_positive: z.boolean().nullish(),
    // Seconds since the Unix epoch.
    start_time: z.number(),
    // The last frame the bird was detected on. `end_time` comes later: Frigate only lets a bird go after it has
    // missed it on several frames (`max_disappeared`, fewer for a bird tracked briefly).
    frame_time: z.number().nullish(),
    end_time: z.number().nullish(),
    has_snapshot: z.boolean(),
    has_clip: z.boolean(),
    // On that last frame: left, top, right, bottom, in pixels of the detection stream.
    box: z.tuple([z.number(), z.number(), z.number(), z.number()]).nullish().catch(null),
  }),
});

/** A bird tracked by Frigate, from one frame to the next. Several messages describe the same detection. */
export type Detection = {
  frigateId: string;
  camera: string;
  startedAt: Date;
  /** Absent while the bird is being tracked. */
  endedAt: Date | null;
  /**
   * The last time the bird was actually detected, only given by MQTT messages: Frigate's API does not keep it. Left
   * out, a known value is kept.
   */
  lastSeenAt?: Date | null;
  score: number | null;
  hasSnapshot: boolean;
  hasClip: boolean;
  /** Where the bird was last seen, in pixels of the detection stream: only for a bird gone without an image. */
  lastBox?: [number, number, number, number] | null;
};

const toDate = (seconds: number) => new Date(Math.round(seconds * 1000));

/** Earliest plausible detection: anything older is a broken or forged message. */
const EARLIEST = Date.UTC(2015, 0, 1);
/** Clock difference tolerated between Frigate and Oizo. */
const CLOCK_SKEW = 24 * 3600_000;
/** Longest plausible detection: a bird does not stay in view for half a day. */
export const MAX_DETECTION = 12 * 3600_000;
// Frigate's event identifiers (`1796747146.080924-abc`): never a path of their own (`.`, `..`).
const ID = /^(?!\.+$)[\w.-]{1,128}$/;

/**
 * True for a detection whose identifier and times are plausible. A single message with an arbitrary span would
 * otherwise pull every detection of its site into one visit. Exported for tests.
 */
export const isPlausible = (detection: Detection, now = Date.now()) => {
  const start = detection.startedAt.getTime();
  const end = detection.endedAt?.getTime();
  return (
    ID.test(detection.frigateId) &&
    detection.camera.length > 0 &&
    detection.camera.length <= 100 &&
    start >= EARLIEST &&
    start <= now + CLOCK_SKEW &&
    (end === undefined || (end >= start && end - start <= MAX_DETECTION))
  );
};

/** `null` for what is not a bird, or for an unreadable message. */
export const parseDetection = (payload: string): Detection | null => {
  let json: unknown;
  try {
    json = JSON.parse(payload);
  } catch {
    return null;
  }

  const message = eventMessageSchema.safeParse(json);
  if (!message.success) return null;

  const event = message.data.after;
  if (event.label !== 'bird' || event.false_positive) return null;

  const detection: Detection = {
    frigateId: event.id,
    camera: event.camera,
    startedAt: toDate(event.start_time),
    endedAt: event.end_time ? toDate(event.end_time) : null,
    // Only within the detection: anything else is not a frame of it.
    lastSeenAt:
      event.frame_time &&
      event.frame_time >= event.start_time &&
      (!event.end_time || event.frame_time <= event.end_time)
        ? toDate(event.frame_time)
        : null,
    score: event.top_score ?? null,
    hasSnapshot: event.has_snapshot,
    hasClip: event.has_clip,
    ...(message.data.type === 'end' && !event.has_snapshot && { lastBox: event.box ?? null }),
  };
  return isPlausible(detection) ? detection : null;
};

// An API event (`GET /api/events`). Its `sub_label` is ignored, as on MQTT.
const apiEventSchema = z.object({
  id: z.string(),
  camera: z.string(),
  label: z.string(),
  start_time: z.number(),
  end_time: z.number().nullish(),
  has_snapshot: z.boolean(),
  has_clip: z.boolean(),
  data: z.object({ top_score: z.number().nullish() }).nullish(),
});

const PAGE_SIZE = 100;

/** Address of a Frigate resource, whether its URL ends with "/" or not. */
export const frigateEndpoint = (frigateUrl: string, path: string) =>
  new URL(path, frigateUrl.endsWith('/') ? frigateUrl : `${frigateUrl}/`);

const addressOf = (frigateUrl: string, path: string | URL) =>
  typeof path === 'string' ? frigateEndpoint(frigateUrl, path) : path;

/** A refusal of Frigate, in the words the list of the jobs reads back (`reason` in `jobs.ts`). */
export const frigateRefused = (status: number) => new Error(`Frigate answered ${status}`);

/** Frigate's answer, even a refusal, or `null` when it does not answer in time. */
export const frigateGet = (frigateUrl: string, path: string | URL, timeout = 10_000) =>
  fetch(addressOf(frigateUrl, path), { signal: AbortSignal.timeout(timeout) }).catch(() => null);

/** Frigate's answer. Throws when it does not answer in time, or refuses. */
export const frigateFetch = async (frigateUrl: string, path: string | URL, timeout = 10_000) => {
  const response = await fetch(addressOf(frigateUrl, path), { signal: AbortSignal.timeout(timeout) });
  if (!response.ok) throw frigateRefused(response.status);
  return response;
};

/** What Frigate answers in JSON, read with `schema`. Throws as `frigateFetch`, or when the answer is another. */
export const frigateJson = async <T>(frigateUrl: string, path: string | URL, schema: z.ZodType<T>, timeout = 10_000) =>
  schema.parse(await (await frigateFetch(frigateUrl, path, timeout)).json());

/** The birds detected since `after`, from oldest to most recent. */
export const fetchDetections = async (frigateUrl: string, after?: Date): Promise<Detection[]> => {
  const detections: Detection[] = [];
  let before: number | undefined;

  // The API answers from most recent to oldest: we go back page by page with `before`.
  do {
    const url = frigateEndpoint(frigateUrl, 'api/events');
    url.searchParams.set('labels', 'bird');
    url.searchParams.set('include_thumbnails', '0');
    url.searchParams.set('limit', String(PAGE_SIZE));
    if (after) url.searchParams.set('after', String(after.getTime() / 1000));
    if (before) url.searchParams.set('before', String(before));

    const events = await frigateJson(frigateUrl, url, z.array(apiEventSchema), 30_000);

    detections.push(
      ...events
        .map(event => ({
          frigateId: event.id,
          camera: event.camera,
          startedAt: toDate(event.start_time),
          endedAt: event.end_time ? toDate(event.end_time) : null,
          score: event.data?.top_score ?? null,
          hasSnapshot: event.has_snapshot,
          hasClip: event.has_clip,
        }))
        .filter(detection => isPlausible(detection)),
    );

    before = events.length === PAGE_SIZE ? events.at(-1)!.start_time : undefined;
  } while (before);

  return detections.reverse();
};

const recordingSchema = z.object({ start_time: z.number(), end_time: z.number() });

/** A camera's recordings between two moments, from oldest to most recent. */
export const fetchRecordings = async (
  frigateUrl: string,
  camera: string,
  after: Date,
  before: Date,
  timeout = 10_000,
) => {
  const url = frigateEndpoint(frigateUrl, `api/${encodeURIComponent(camera)}/recordings`);
  url.searchParams.set('after', String(after.getTime() / 1000));
  url.searchParams.set('before', String(before.getTime() / 1000));

  return (await frigateJson(frigateUrl, url, z.array(recordingSchema), timeout))
    .map(recording => ({ start: recording.start_time * 1000, end: recording.end_time * 1000 }))
    .sort((a, b) => a.start - b.start);
};

// `GET /api/stats`, reduced to what each camera receives and what the detection makes of it.
const frigateStatsSchema = z.object({
  cameras: z.record(
    z.string(),
    z
      .object({
        camera_fps: z.number(),
        process_fps: z.number().nullish(),
        detection_enabled: z.union([z.boolean(), z.number()]).nullish(),
      })
      .loose(),
  ),
});

export type CameraRates = {
  /** Frames per second received from the stream. */
  received: number;
  /** Frames per second the detection goes through; `null` when it is turned off, or not given. */
  analyzed: number | null;
  /** Whether the detection is turned on; `null` when not given. */
  detects: boolean | null;
};

/** What Frigate receives and analyzes of each camera, as it counts it. Throws if Frigate does not answer. */
export const fetchCameraRates = async (frigateUrl: string): Promise<Map<string, CameraRates>> => {
  const stats = await frigateJson(frigateUrl, 'api/stats', frigateStatsSchema);
  return new Map(
    Object.entries(stats.cameras).map(([name, camera]) => {
      const detects = camera.detection_enabled == null ? null : !!camera.detection_enabled;
      const analyzed = detects === false ? null : (camera.process_fps ?? null);
      return [name, { received: camera.camera_fps, analyzed, detects }];
    }),
  );
};

// `GET /api/config`, reduced to what each camera's recordings are written with.
const recordArgsSchema = z.object({
  cameras: z.record(
    z.string(),
    z
      .object({
        ffmpeg: z
          .object({ output_args: z.object({ record: z.union([z.string(), z.array(z.string())]).nullish() }).loose() })
          .loose(),
      })
      .loose(),
  ),
});

/**
 * Whether Frigate records a camera's sound, from the arguments of its recordings: one of its presets that keep the
 * sound (`preset-record-generic-audio-copy`, `-audio-aac`, …) or arguments of its own that encode it (`-c:a` without
 * `-an`). Frigate's default arguments leave the sound out.
 */
export const recordsSound = (args: string | string[] | null | undefined) => {
  const words = (Array.isArray(args) ? args.join(' ') : (args ?? '')).split(/\s+/);
  if (words.some(word => /^preset-record-.*audio/.test(word))) return true;
  return words.includes('-c:a') && !words.includes('-an');
};

/** The cameras whose sound Frigate records. Throws if Frigate does not answer. */
export const fetchCamerasWithSound = async (frigateUrl: string) => {
  const config = await frigateJson(frigateUrl, 'api/config', recordArgsSchema);
  return Object.entries(config.cameras).flatMap(([name, camera]) =>
    recordsSound(camera.ffmpeg.output_args.record) ? [name] : [],
  );
};

// `GET /api/config`, reduced to how long each camera's recordings are kept before a detection.
const preCaptureSchema = z.object({
  cameras: z.record(
    z.string(),
    z
      .object({
        record: z
          .object({
            alerts: z.object({ pre_capture: z.number().nonnegative() }).loose(),
            detections: z.object({ pre_capture: z.number().nonnegative() }).loose(),
          })
          .loose(),
      })
      .loose(),
  ),
});

/**
 * How many seconds of recordings Frigate keeps before each detection, by camera: its `pre_capture`, that of alerts
 * or of detections, whichever is shorter (a bird may be either, depending on Frigate's review settings). Throws if
 * Frigate does not answer within `timeout`.
 */
export const fetchPreCaptures = async (frigateUrl: string, timeout = 10_000) => {
  const config = await frigateJson(frigateUrl, 'api/config', preCaptureSchema, timeout);
  return new Map(
    Object.entries(config.cameras).map(([name, { record }]) => [
      name,
      Math.min(record.alerts.pre_capture, record.detections.pre_capture),
    ]),
  );
};

const detectSizeSchema = z.object({
  cameras: z.record(
    z.string(),
    z.object({ detect: z.object({ width: z.number().positive(), height: z.number().positive() }) }),
  ),
});

/** The size of a camera's detection stream, which its boxes are in; empty for a camera Frigate does not know. */
export const fetchDetectSize = async (frigateUrl: string, camera: string) => {
  return (await frigateJson(frigateUrl, 'api/config', detectSizeSchema)).cameras[camera]?.detect;
};

const frigateConfigSchema = z.object({
  cameras: z.record(z.string(), z.object({ enabled: z.boolean().nullish() }).loose()),
});

/** Checks that an address leads to Frigate: its version and cameras. */
export const checkFrigate = async (frigateUrl: string, t: Translate = translator()): Promise<FrigateCheck> => {
  try {
    const response = await fetch(frigateEndpoint(frigateUrl, 'api/config'), { signal: AbortSignal.timeout(10_000) });
    if (!response.ok) return { ok: false, error: t('errors.frigateStatus', { status: response.status }) };

    const config = frigateConfigSchema.safeParse(await response.json().catch(() => null));
    if (!config.success) return { ok: false, error: t('errors.notFrigate') };

    const version = await fetch(frigateEndpoint(frigateUrl, 'api/version'), { signal: AbortSignal.timeout(10_000) })
      .then(answer => (answer.ok ? answer.text() : null))
      .catch(() => null);

    const cameras = Object.entries(config.data.cameras)
      .filter(([, camera]) => camera.enabled !== false)
      .map(([name]) => name);
    return { ok: true, version: version?.trim() || null, cameras };
  } catch (error) {
    const timeout = error instanceof Error && error.name === 'TimeoutError';
    return { ok: false, error: t(timeout ? 'errors.frigateTimeout' : 'errors.unreachable') };
  }
};
