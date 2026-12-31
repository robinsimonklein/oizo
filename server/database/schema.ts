import { index, integer, primaryKey, real, snakeCase, text, unique } from 'drizzle-orm/sqlite-core';
import type { Role } from '../../shared/utils/account';
import type { AccountLinkKind } from '../../shared/utils/account-link';
import type { DeviceKind, DeviceReport } from '../../shared/utils/device';
import type { InaturalistProject, TaxonRank } from '../../shared/utils/inaturalist';
import type { ReserveView, ReserveZone } from '../../shared/utils/reserve';

// better-auth tables (https://better-auth.com/docs/concepts/database), with the fields of the
// `username` and `admin` plugins, the `locale` additional field, and the table of the `passkey` plugin.

export const userTable = snakeCase.table('user', {
  id: text().primaryKey(),
  name: text().notNull(),
  // Dummy, see `placeholderEmail()`.
  email: text().notNull().unique(),
  emailVerified: integer({ mode: 'boolean' }).notNull(),
  image: text(),
  username: text().unique(),
  displayUsername: text(),
  role: text(),
  banned: integer({ mode: 'boolean' }),
  banReason: text(),
  banExpires: integer({ mode: 'timestamp_ms' }),
  // Language of the interface and of the notifications (`en`, `fr`, `de`, `es`), declared as an additional field of better-auth.
  // Empty until the account picks one or signs in from a browser that tells it.
  locale: text(),
  createdAt: integer({ mode: 'timestamp_ms' }).notNull(),
  updatedAt: integer({ mode: 'timestamp_ms' }).notNull(),
  // When the account went through its first screen (`/onboarding`), declared like `locale`. Empty: to be shown.
  onboardedAt: integer({ mode: 'timestamp_ms' }),
});

export const sessionTable = snakeCase.table(
  'session',
  {
    id: text().primaryKey(),
    userId: text()
      .notNull()
      .references(() => userTable.id, { onDelete: 'cascade' }),
    token: text().notNull().unique(),
    expiresAt: integer({ mode: 'timestamp_ms' }).notNull(),
    ipAddress: text(),
    userAgent: text(),
    impersonatedBy: text(),
    createdAt: integer({ mode: 'timestamp_ms' }).notNull(),
    updatedAt: integer({ mode: 'timestamp_ms' }).notNull(),
  },
  t => [index('session_user_id_idx').on(t.userId)],
);

export const accountTable = snakeCase.table(
  'account',
  {
    id: text().primaryKey(),
    userId: text()
      .notNull()
      .references(() => userTable.id, { onDelete: 'cascade' }),
    accountId: text().notNull(),
    providerId: text().notNull(),
    accessToken: text(),
    refreshToken: text(),
    accessTokenExpiresAt: integer({ mode: 'timestamp_ms' }),
    refreshTokenExpiresAt: integer({ mode: 'timestamp_ms' }),
    scope: text(),
    idToken: text(),
    password: text(),
    createdAt: integer({ mode: 'timestamp_ms' }).notNull(),
    updatedAt: integer({ mode: 'timestamp_ms' }).notNull(),
  },
  t => [index('account_user_id_idx').on(t.userId)],
);

export const verificationTable = snakeCase.table(
  'verification',
  {
    id: text().primaryKey(),
    identifier: text().notNull(),
    value: text().notNull(),
    expiresAt: integer({ mode: 'timestamp_ms' }).notNull(),
    createdAt: integer({ mode: 'timestamp_ms' }).notNull(),
    updatedAt: integer({ mode: 'timestamp_ms' }).notNull(),
  },
  t => [index('verification_identifier_idx').on(t.identifier)],
);

// A passkey of an account, as the `passkey` plugin stores it. It only works on the host it was created on
// (`passkeyHost()`).
export const passkeyTable = snakeCase.table(
  'passkey',
  {
    id: text().primaryKey(),
    // Given by the account, to tell its passkeys apart.
    name: text(),
    publicKey: text().notNull(),
    userId: text()
      .notNull()
      .references(() => userTable.id, { onDelete: 'cascade' }),
    credentialID: text('credential_id').notNull(),
    counter: integer().notNull(),
    // `singleDevice` or `multiDevice` (synced by a password manager).
    deviceType: text().notNull(),
    backedUp: integer({ mode: 'boolean' }).notNull(),
    transports: text(),
    createdAt: integer({ mode: 'timestamp_ms' }),
    // Model of the authenticator, when it tells.
    aaguid: text(),
  },
  t => [index('passkey_user_id_idx').on(t.userId), index('passkey_credential_id_idx').on(t.credentialID)],
);

// The species the models can recognize, of every region, filled at startup from `species.json`.
export const speciesTable = snakeCase.table('species', {
  id: integer().primaryKey({ autoIncrement: true }),
  // Name of the class in the model.
  englishName: text().notNull().unique(),
  scientificName: text(),
  frenchName: text().notNull(),
  // Image picked by hand to illustrate the species, instead of the best recognized one.
  coverDetectionId: text(),
  // IOC names in the other languages (empty until the next startup seeds them).
  germanName: text().notNull().default(''),
  spanishName: text().notNull().default(''),
  // The color a usual species holds in the charts and timelines, a slot from 1 (`assignColorSlots`); empty otherwise.
  color: integer(),
});

// What Wikidata and Wikipedia say about a species, kept for a month. The article (link, extract, image) depends on the
// language, the rest does not: one row per species and language.
export const speciesInfoTable = snakeCase.table(
  'species_info',
  {
    speciesId: integer()
      .notNull()
      .references(() => speciesTable.id, { onDelete: 'cascade' }),
    // Language of the Wikipedia article (`en`, `fr`, `de`, `es`).
    locale: text().notNull(),
    // IUCN Red List category: LC, NT, VU, EN, CR, EW, EX, DD.
    iucnStatus: text(),
    // Centimeters.
    lengthCm: real(),
    wingspanCm: real(),
    wikipediaUrl: text(),
    extract: text(),
    imageUrl: text(),
    fetchedAt: integer({ mode: 'timestamp_ms' }).notNull(),
  },
  t => [primaryKey({ columns: [t.speciesId, t.locale] })],
);

// An observed place: feeder, nest box.
export const siteTable = snakeCase.table('site', {
  id: integer().primaryKey({ autoIncrement: true }),
  name: text().notNull(),
  type: text({ enum: ['feeder', 'nestbox'] }).notNull(),
  // Position, to know the species observed nearby (GBIF).
  latitude: real(),
  longitude: real(),
  // Last local species list obtained from GBIF. Empty: no region is assumed and every species of the model is allowed.
  speciesFetchedAt: integer({ mode: 'timestamp_ms' }),
  createdAt: integer({ mode: 'timestamp_ms' }).notNull(),
  // Automatic gap between two visits, computed from the site's own detections (`visit-gap.ts`). Empty: too few
  // detections, or no clear valley between the short and the long absences.
  visitGapSeconds: integer(),
  visitGapComputedAt: integer({ mode: 'timestamp_ms' }),
  // Bird observations in GBIF around the site for each month, January first: what a species' own counts are measured
  // against to say how common it is at a time of year. Empty until GBIF has answered.
  monthTotals: text({ mode: 'json' }).$type<number[]>(),
  // Frigate's detection is turned off at night on its cameras (`server/utils/night-pause.ts`).
  nightPause: integer({ mode: 'boolean' }).notNull().default(false),
});

// The species that can be seen on a site: observed nearby according to GBIF, or chosen by hand.
export const siteSpeciesTable = snakeCase.table(
  'site_species',
  {
    siteId: integer()
      .notNull()
      .references(() => siteTable.id, { onDelete: 'cascade' }),
    speciesId: integer()
      .notNull()
      .references(() => speciesTable.id, { onDelete: 'cascade' }),
    // Observations in GBIF around the site, 0 if none.
    occurrences: integer().notNull().default(0),
    // Choice made by hand, which takes precedence over GBIF.
    choice: text({ enum: ['include', 'exclude'] }),
    // The same observations month by month, January first (see `site.monthTotals`).
    months: text({ mode: 'json' }).$type<number[]>(),
  },
  t => [primaryKey({ columns: [t.siteId, t.speciesId] })],
);

// A site's weather every 15 minutes, or every hour where Open-Meteo has no finer data (forecast models), to match it
// with visits.
export const weatherTable = snakeCase.table(
  'weather',
  {
    siteId: integer()
      .notNull()
      .references(() => siteTable.id, { onDelete: 'cascade' }),
    // Start of the quarter hour (or of the hour).
    time: integer({ mode: 'timestamp_ms' }).notNull(),
    // °C, mm and cm over the period, km/h, % cloud cover.
    temperature: real(),
    precipitation: real(),
    snowfall: real(),
    windSpeed: real(),
    cloudCover: real(),
    // WMO code of the weather.
    weatherCode: integer(),
    // % relative humidity (last: added after the first version).
    humidity: real(),
  },
  t => [primaryKey({ columns: [t.siteId, t.time] })],
);

// A site's seasonal normal: the mean daily temperature of each calendar day over 1991–2020 (Open-Meteo's historical
// API), smoothed over the 15 days around it. Fetched once per site, again when it moves.
export const climateNormalTable = snakeCase.table(
  'climate_normal',
  {
    siteId: integer()
      .notNull()
      .references(() => siteTable.id, { onDelete: 'cascade' }),
    // Calendar day as month × 100 + day: 101 for 1 January, 229 for 29 February, 1231 for 31 December.
    day: integer().notNull(),
    // °C.
    temperature: real().notNull(),
  },
  t => [primaryKey({ columns: [t.siteId, t.day] })],
);

// A connected service (Netatmo, later iNaturalist…): its credentials and tokens, as JSON whose shape belongs to the
// integration (`server/utils/integrations/`). Never sent to the browser as is.
export const integrationTable = snakeCase.table('integration', {
  // `netatmo`…
  key: text().primaryKey(),
  config: text({ mode: 'json' }).$type<Record<string, unknown>>().notNull(),
  connectedAt: integer({ mode: 'timestamp_ms' }),
  // Last failure (token refresh, API), shown in the settings until the next success.
  lastError: text(),
  updatedAt: integer({ mode: 'timestamp_ms' }).notNull(),
});

// A local weather station linked to a site: its values replace Open-Meteo's for the fields it measures.
export const weatherStationTable = snakeCase.table('weather_station', {
  id: integer().primaryKey({ autoIncrement: true }),
  // One station per site.
  siteId: integer()
    .notNull()
    .unique()
    .references(() => siteTable.id, { onDelete: 'cascade' }),
  // Weather source (`server/utils/weather-sources/`), for example `netatmo`.
  provider: text().notNull(),
  // The station's id within its provider (for Netatmo, the main module's MAC address).
  externalId: text().notNull(),
  // What the source needs to read this station (for Netatmo: device and module ids), and its name.
  config: text({ mode: 'json' }).$type<Record<string, unknown>>().notNull(),
  name: text().notNull(),
  // Time of the latest reading kept, where the next fetch resumes.
  lastReadingAt: integer({ mode: 'timestamp_ms' }),
  lastSuccessAt: integer({ mode: 'timestamp_ms' }),
  lastError: text(),
  createdAt: integer({ mode: 'timestamp_ms' }).notNull(),
});

// What a station measured. A reading stands for the period centered on its time (30 minutes for Netatmo): means for
// temperature, humidity and wind, total for precipitation.
export const weatherStationReadingTable = snakeCase.table(
  'weather_station_reading',
  {
    stationId: integer()
      .notNull()
      .references(() => weatherStationTable.id, { onDelete: 'cascade' }),
    time: integer({ mode: 'timestamp_ms' }).notNull(),
    // °C, % relative humidity, mm over the period, km/h.
    temperature: real(),
    humidity: real(),
    precipitation: real(),
    windSpeed: real(),
  },
  t => [primaryKey({ columns: [t.stationId, t.time] })],
);

export const cameraTable = snakeCase.table(
  'camera',
  {
    id: integer().primaryKey({ autoIncrement: true }),
    siteId: integer()
      .notNull()
      .references(() => siteTable.id, { onDelete: 'cascade' }),
    // Name of the camera in Frigate's configuration.
    frigateName: text().notNull().unique(),
    createdAt: integer({ mode: 'timestamp_ms' }).notNull(),
    // Since when something has hidden or blurred its view (`server/utils/camera-view.ts`). Empty: the view is clear, or
    // not known yet.
    obstructedAt: integer({ mode: 'timestamp_ms' }),
    // Since when Oizo has turned its detection off for the night. Empty: it did not, whoever else may have.
    detectionPausedAt: integer({ mode: 'timestamp_ms' }),
  },
  t => [index('camera_site_id_idx').on(t.siteId)],
);

// The seed reserve seen by a camera: a zone of its image, and how much of it still looks full
// (`server/utils/reserve.ts`).
export const reserveTable = snakeCase.table('reserve', {
  cameraId: integer()
    .primaryKey()
    .references(() => cameraTable.id, { onDelete: 'cascade' }),
  // Its four corners, clockwise, in shares of the image's width and height.
  zone: text({ mode: 'json' }).$type<ReserveZone>().notNull(),
  // When it was last filled, said by hand or seen.
  filledAt: integer({ mode: 'timestamp_ms' }).notNull(),
  // What it looks like full is learned during the day that follows.
  learnedFrom: integer({ mode: 'timestamp_ms' }).notNull(),
  // After a whole day, seeds could not be told from a plain surface.
  unreadable: integer({ mode: 'boolean' }).notNull().default(false),
  // Share of the zone that still looks full (0 to 1), when it was read. Empty as long as nothing can be compared.
  level: real(),
  readAt: integer({ mode: 'timestamp_ms' }),
  // The level of the last hour alone: a fall counts once two hours in a row agree.
  lastLevel: real(),
  // For each part of the zone, since when (ms) it has had another color than full; null: it has not.
  recoloredSince: text({ mode: 'json' }).$type<(number | null)[]>(),
});

// What the full reserve looks like, by hour of the day.
export const reserveViewTable = snakeCase.table(
  'reserve_view',
  {
    cameraId: integer()
      .notNull()
      .references(() => reserveTable.cameraId, { onDelete: 'cascade' }),
    // 0 to 23, in the solar time of the site: the same light all year, whatever the clock says.
    hour: integer().notNull(),
    view: text({ mode: 'json' }).$type<ReserveView>().notNull(),
    learnedAt: integer({ mode: 'timestamp_ms' }).notNull(),
  },
  t => [primaryKey({ columns: [t.cameraId, t.hour] })],
);

// How little detail a camera's view came down to on each of the last days: what its view of today is compared to.
export const cameraViewTable = snakeCase.table(
  'camera_view',
  {
    cameraId: integer()
      .notNull()
      .references(() => cameraTable.id, { onDelete: 'cascade' }),
    // Day since the Unix epoch, in the solar time of the site: daylight never straddles two of them.
    day: integer().notNull(),
    // The lowest detail that lasted (`shared/utils/camera-view.ts`). Empty for a day the view was obstructed: such a
    // day teaches nothing about the clear view.
    detail: real(),
  },
  t => [primaryKey({ columns: [t.cameraId, t.day] })],
);

// A moment of activity on a site: birds of any species, until none has been seen for a while (`visitGapSeconds`).
export const visitTable = snakeCase.table(
  'visit',
  {
    id: integer().primaryKey({ autoIncrement: true }),
    siteId: integer()
      .notNull()
      .references(() => siteTable.id, { onDelete: 'cascade' }),
    startedAt: integer({ mode: 'timestamp_ms' }).notNull(),
    // Empty while a bird is being tracked.
    endedAt: integer({ mode: 'timestamp_ms' }),
    // Merged or split by hand: its detections are no longer grouped automatically.
    lockedAt: integer({ mode: 'timestamp_ms' }),
    // Video copied into the application's storage, with the interval it covers: a merged or split visit changes
    // interval and its video is copied again.
    clipSavedAt: integer({ mode: 'timestamp_ms' }),
    clipStartedAt: integer({ mode: 'timestamp_ms' }),
    clipEndedAt: integer({ mode: 'timestamp_ms' }),
    clipAttempts: integer().notNull().default(0),
    // The Frigate recordings the copied video joins end to end (in milliseconds), asked once as it is copied: its
    // page then knows where the gaps are without waiting for Frigate, even after Frigate has purged them.
    clipRecordings: text({ mode: 'json' }).$type<{ start: number; end: number }[]>(),
    // The interval whose sound the sound model listened to (see `visit_sound`), and the model's version: listened to
    // again when the visit changes interval (merged, split) or the model is updated.
    soundStartedAt: integer({ mode: 'timestamp_ms' }),
    soundEndedAt: integer({ mode: 'timestamp_ms' }),
    soundModel: text(),
    // How many seconds before `clip_started_at` the copied video starts: Frigate's `pre_capture` when it was copied.
    clipPreRoll: real(),
    // Not before this time, after a failure (`server/utils/retries.ts`). Empty with exhausted attempts: nothing left to
    // copy, or a copy deleted on purpose.
    clipRetryAt: integer({ mode: 'timestamp_ms' }),
    // The same for its sound.
    soundAttempts: integer().notNull().default(0),
    soundRetryAt: integer({ mode: 'timestamp_ms' }),
    // How far the copied video is from the birds' times, in milliseconds, for those whose own shift is not known
    // (`detection.video_shift`). Empty until it is measured (`server/utils/video-shift.ts`).
    videoShift: integer(),
  },
  t => [index('visit_site_id_started_at_idx').on(t.siteId, t.startedAt)],
);

// A visit an account marked as favorite, for itself: each account has its own. A visit's video is kept as long as at
// least one account has it here.
export const favoriteTable = snakeCase.table(
  'favorite',
  {
    userId: text()
      .notNull()
      .references(() => userTable.id, { onDelete: 'cascade' }),
    visitId: integer()
      .notNull()
      .references(() => visitTable.id, { onDelete: 'cascade' }),
    createdAt: integer({ mode: 'timestamp_ms' }).notNull(),
  },
  t => [primaryKey({ columns: [t.userId, t.visitId] }), index('favorite_visit_id_idx').on(t.visitId)],
);

// What the sound model heard during a visit: one row per species and window of its video where it scored high enough
// to be kept (see `sound-analysis.ts`). The times are seconds of the video, as the player and the spectrogram's.
export const visitSoundTable = snakeCase.table(
  'visit_sound',
  {
    visitId: integer()
      .notNull()
      .references(() => visitTable.id, { onDelete: 'cascade' }),
    speciesId: integer()
      .notNull()
      .references(() => speciesTable.id),
    start: real().notNull(),
    end: real().notNull(),
    score: real().notNull(),
  },
  t => [index('visit_sound_visit_id_idx').on(t.visitId)],
);

// The species seen during a visit, computed from its detections (see `presencesOf`): one row per species.
export const visitSpeciesTable = snakeCase.table(
  'visit_species',
  {
    visitId: integer()
      .notNull()
      .references(() => visitTable.id, { onDelete: 'cascade' }),
    speciesId: integer()
      .notNull()
      .references(() => speciesTable.id),
    // Birds of the species seen at the same time, at most.
    birds: integer().notNull(),
    detections: integer().notNull(),
    // The model's best confidence for the species among the detections.
    score: real(),
    // Set by hand on at least one of the detections.
    reviewed: integer({ mode: 'boolean' }).notNull(),
  },
  t => [primaryKey({ columns: [t.visitId, t.speciesId] }), index('visit_species_species_id_idx').on(t.speciesId)],
);

// A bird tracked by Frigate. The application then identifies its species.
export const detectionTable = snakeCase.table(
  'detection',
  {
    // Event identifier in Frigate.
    id: text().primaryKey(),
    cameraId: integer()
      .notNull()
      .references(() => cameraTable.id, { onDelete: 'cascade' }),
    visitId: integer().references(() => visitTable.id, { onDelete: 'set null' }),
    startedAt: integer({ mode: 'timestamp_ms' }).notNull(),
    endedAt: integer({ mode: 'timestamp_ms' }),
    // Frigate's confidence that it is a bird.
    score: real(),
    speciesId: integer().references(() => speciesTable.id),
    speciesScore: real(),
    // Identification queue: to process as long as `identifiedAt` is empty.
    identifiedAt: integer({ mode: 'timestamp_ms' }),
    identificationAttempts: integer().notNull().default(0),
    hasSnapshot: integer({ mode: 'boolean' }).notNull(),
    // Flagged "not a bird": kept so Frigate does not bring it back, but outside any visit.
    dismissedAt: integer({ mode: 'timestamp_ms' }),
    // Images (full frame, crop, thumbnail) copied into the application's storage: Frigate purges them.
    mediaSavedAt: integer({ mode: 'timestamp_ms' }),
    mediaAttempts: integer().notNull().default(0),
    // The bird's box in Frigate's snapshot, relative to the image (x, y, width, height between 0 and 1), read from
    // Frigate before identifying: the bird is identified on a crop of its own box, not on a wider image that may
    // hold other birds.
    box: text({ mode: 'json' }).$type<[number, number, number, number]>(),
    // Species set by hand on this detection (on its own, or for its visit): it is then taken as certain, and the model
    // no longer changes it.
    reviewedAt: integer({ mode: 'timestamp_ms' }),
    // Time of the frame the snapshot and its box come from (Frigate 0.17 and later): the bird is then cropped from the
    // recording at that time, at the record stream's resolution.
    snapshotAt: integer({ mode: 'timestamp_ms' }),
    // The model's best species for this bird, best first, with their probabilities (its own species among them):
    // offered to confirm or correct the visit.
    alternatives: text({ mode: 'json' }).$type<{ speciesId: number; score: number }[]>(),
    // The last frame the bird was detected on (MQTT only): Frigate ends a detection only after missing the bird on
    // several frames, so `endedAt` comes seconds after it left.
    lastSeenAt: integer({ mode: 'timestamp_ms' }),
    // How good its crop is as a portrait of its species (`server/utils/photo-score.ts`), higher is better: measured once
    // the crop is copied. Empty while it is not.
    photoScore: real(),
    // The account that set the species by hand (`reviewedAt`): who vouches for the species, as an export to an outside platform says. Empty for
    // species set before it was kept, or by an account since deleted.
    reviewedBy: text().references(() => userTable.id, { onDelete: 'set null' }),
    // Not before this time, after a failure (`server/utils/retries.ts`).
    identificationRetryAt: integer({ mode: 'timestamp_ms' }),
    // As `visit.clip_retry_at`.
    mediaRetryAt: integer({ mode: 'timestamp_ms' }),
    // The bird's box on the last frame it was seen on (left, top, right, bottom, in pixels of the detection stream), only
    // for a bird Frigate kept no image of: its photo is then taken from the recording (`server/utils/recording-photo.ts`).
    lastBox: text({ mode: 'json' }).$type<[number, number, number, number]>(),
    // When the bird is seen in its visit's video, against its own times, in milliseconds: the recordings' clock is not
    // the detections'. Empty when it could not be measured.
    videoShift: integer(),
  },
  t => [index('detection_visit_id_idx').on(t.visitId)],
);

// A machine of the installation, watched on the "System" screen: the application's own server (`oizo`), Frigate's
// (`frigate`), or any device that publishes its measurements on the broker (`agent`, see `server/utils/devices.ts`).
export const deviceTable = snakeCase.table('device', {
  // `oizo`, `frigate`, or the identifier an agent publishes under.
  id: text().primaryKey(),
  kind: text().$type<DeviceKind>().notNull(),
  name: text().notNull(),
  lastSeenAt: integer({ mode: 'timestamp_ms' }).notNull(),
  // The whole last report: the measurements, their totals in bytes and the details of its kind.
  latest: text({ mode: 'json' }).$type<DeviceReport>().notNull(),
  createdAt: integer({ mode: 'timestamp_ms' }).notNull(),
});

// What a device measured, one value per measure, instance and minute at most, kept a day (`shared/utils/device.ts`
// lists the measures). `instance` tells apart what a device has several of (a camera, a detector): empty otherwise.
export const deviceMetricTable = snakeCase.table(
  'device_metric',
  {
    deviceId: text()
      .notNull()
      .references(() => deviceTable.id, { onDelete: 'cascade' }),
    name: text().notNull(),
    instance: text().notNull().default(''),
    time: integer({ mode: 'timestamp_ms' }).notNull(),
    value: real().notNull(),
  },
  t => [primaryKey({ columns: [t.deviceId, t.name, t.instance, t.time] })],
);

// The same measures averaged by slice of ten minutes, kept a week: what the minutes become once they are a day old.
// Written together with the minutes, so that no job has to fold them afterwards.
export const deviceTrendTable = snakeCase.table(
  'device_trend',
  {
    deviceId: text()
      .notNull()
      .references(() => deviceTable.id, { onDelete: 'cascade' }),
    name: text().notNull(),
    instance: text().notNull().default(''),
    time: integer({ mode: 'timestamp_ms' }).notNull(),
    sum: real().notNull(),
    count: integer().notNull(),
  },
  t => [primaryKey({ columns: [t.deviceId, t.name, t.instance, t.time] })],
);

// Application settings, changed in the administration: one row per setting, value as JSON.
export const settingTable = snakeCase.table('setting', {
  key: text().primaryKey(),
  value: text({ mode: 'json' }).notNull(),
  updatedAt: integer({ mode: 'timestamp_ms' }).notNull(),
});

// What each account wants to receive. A row only exists once settings are saved: without it, the defaults of
// `shared/utils/notification.ts` apply.
export const notificationPreferenceTable = snakeCase.table('notification_preference', {
  userId: text()
    .primaryKey()
    .references(() => userTable.id, { onDelete: 'cascade' }),
  // Notification types received (JSON list).
  types: text({ mode: 'json' }).$type<string[]>().notNull(),
  // Quiet hours, in minutes since midnight in the account's time zone. Start equal to end: no quiet hours.
  quietStart: integer().notNull(),
  quietEnd: integer().notNull(),
  timezone: text().notNull(),
});

// A device subscribed to Web Push.
export const pushSubscriptionTable = snakeCase.table(
  'push_subscription',
  {
    id: integer().primaryKey({ autoIncrement: true }),
    userId: text()
      .notNull()
      .references(() => userTable.id, { onDelete: 'cascade' }),
    // The session that registered the device: signing out, a revoked session or a password reset forgets the device
    // too. The application registers it again with its new session.
    sessionId: text()
      .notNull()
      .references(() => sessionTable.id, { onDelete: 'cascade' }),
    endpoint: text().notNull().unique(),
    p256dh: text().notNull(),
    auth: text().notNull(),
    createdAt: integer({ mode: 'timestamp_ms' }).notNull(),
    // The application's address on this device: what a notification opens on an Apple device has to be a whole URL
    // (`declarative`, `server/utils/push.ts`). Empty until a device registered by an older version opens Oizo again.
    origin: text(),
  },
  t => [index('push_subscription_user_id_idx').on(t.userId), index('push_subscription_session_id_idx').on(t.sessionId)],
);

// A notification for an account: log, send queue and deduplication all at once.
export const notificationTable = snakeCase.table(
  'notification',
  {
    id: integer().primaryKey({ autoIncrement: true }),
    userId: text()
      .notNull()
      .references(() => userTable.id, { onDelete: 'cascade' }),
    type: text().notNull(),
    // What the notification announces ("new species, this site, this species"): the same event is only created once.
    key: text().notNull(),
    title: text().notNull(),
    body: text().notNull(),
    // Page opened on tap, relative to the application.
    url: text().notNull(),
    createdAt: integer({ mode: 'timestamp_ms' }).notNull(),
    // Empty while the notification waits (quiet hours, cap reached, no subscribed device).
    sentAt: integer({ mode: 'timestamp_ms' }),
    readAt: integer({ mode: 'timestamp_ms' }),
    // Photo shown where the device can (not on iOS), relative to the application: a detection of the visit.
    image: text(),
  },
  t => [index('notification_user_id_created_at_idx').on(t.userId, t.createdAt), unique().on(t.userId, t.key)],
);

// An observation sent to iNaturalist: one species of a visit, by a person who asked for it. It follows the detection
// whose image was sent, which survives a merge or a split of its visit. A detection that disappears leaves the row:
// the observation still exists on iNaturalist.
export const inaturalistObservationTable = snakeCase.table(
  'inaturalist_observation',
  {
    id: integer().primaryKey({ autoIncrement: true }),
    // The observation's identifier on iNaturalist.
    observationId: integer().notNull().unique(),
    detectionId: text().references(() => detectionTable.id, { onDelete: 'set null' }),
    speciesId: integer()
      .notNull()
      .references(() => speciesTable.id),
    // The account that sent it.
    userId: text().references(() => userTable.id, { onDelete: 'set null' }),
    sentAt: integer({ mode: 'timestamp_ms' }).notNull(),
    // The projects of iNaturalist that took it, with their names then.
    projects: text({ mode: 'json' }).$type<InaturalistProject[]>().notNull().default([]),
    // The rank iNaturalist was told: the species, or only its genus or family for a bird one is not sure of, with that
    // taxon's scientific name (empty for a species). `speciesId` is then what the bird was taken for here.
    taxonRank: text().$type<TaxonRank>().notNull().default('species'),
    taxonName: text(),
    // When iNaturalist dates the latest reaction (identification, comment) already looked at: only later ones are
    // notified. Empty while there was none.
    reactionsSeenAt: integer({ mode: 'timestamp_ms' }),
  },
  t => [index('inaturalist_observation_detection_id_idx').on(t.detectionId)],
);

// A link an administrator hands to someone, used once: `invitation` creates an account, `password_reset` gives one a new
// password (`server/utils/account-link.ts`). Its row goes as soon as it is used or cancelled.
export const accountLinkTable = snakeCase.table(
  'account_link',
  {
    id: integer().primaryKey({ autoIncrement: true }),
    kind: text().$type<AccountLinkKind>().notNull(),
    // SHA-256 of the token, which only the link holds: reading the database opens nothing.
    tokenHash: text().notNull().unique(),
    // Invitation: the role of the account it creates.
    role: text().$type<Role>(),
    // Invitation: who it is for, to tell the pending ones apart.
    label: text(),
    // Password reset: the account it is for.
    userId: text().references(() => userTable.id, { onDelete: 'cascade' }),
    // The links of a deleted administrator stop working.
    createdBy: text()
      .notNull()
      .references(() => userTable.id, { onDelete: 'cascade' }),
    expiresAt: integer({ mode: 'timestamp_ms' }).notNull(),
    createdAt: integer({ mode: 'timestamp_ms' }).notNull(),
  },
  t => [index('account_link_user_id_idx').on(t.userId), index('account_link_created_by_idx').on(t.createdBy)],
);

// A read-only public link, opened without an account at `/s/<token>`: one visit, or a whole site (its species, its
// latest visits). Exactly one of `visitId` and `siteId` is set. Deleting the link revokes it; a visit that disappears
// (merged into another, removed) takes its links with it.
export const shareTable = snakeCase.table(
  'share',
  {
    id: integer().primaryKey({ autoIncrement: true }),
    // Random and unguessable (`server/utils/share.ts`): the link's only key.
    token: text().notNull().unique(),
    visitId: integer().references(() => visitTable.id, { onDelete: 'cascade' }),
    siteId: integer().references(() => siteTable.id, { onDelete: 'cascade' }),
    // Shown in place of the site's position (a town, a region…). Coordinates are never shown on a shared page.
    placeLabel: text(),
    // Times of day shown (arrival, duration of presence relative to the sun). Off: only the day is shown.
    showTimes: integer({ mode: 'boolean' }).notNull().default(true),
    // A site's link shows the camera's current image.
    showLive: integer({ mode: 'boolean' }).notNull().default(false),
    // Empty: never expires.
    expiresAt: integer({ mode: 'timestamp_ms' }),
    views: integer().notNull().default(0),
    lastViewedAt: integer({ mode: 'timestamp_ms' }),
    createdBy: text().references(() => userTable.id, { onDelete: 'set null' }),
    createdAt: integer({ mode: 'timestamp_ms' }).notNull(),
  },
  t => [index('share_visit_id_idx').on(t.visitId), index('share_site_id_idx').on(t.siteId)],
);
