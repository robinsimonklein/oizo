import { eq } from 'drizzle-orm';
import { useRuntimeConfig } from 'nitro/runtime-config';
import {
  MIN_SPECIES_SCORE,
  type PublicSettings,
  type Settings,
  settingsSchemas,
  type SettingsUpdate,
  SURE_SPECIES_SCORE,
  VISIT_GAP_SECONDS,
} from '../../shared/utils/settings';
import { DEFAULT_MODEL } from '../../shared/utils/model';
import { settingTable } from '../database/schema';
import { useDrizzle } from './drizzle';
import { translator } from './i18n';
import { decryptSecret, encryptSecret } from './secrets';

/** True when `OIZO_FRIGATE_READ_ONLY` forces the read-only mode on, whatever the saved setting. */
export const isReadOnlyLocked = () =>
  ['1', 'true', 'yes', 'on'].includes(String(useRuntimeConfig().frigateReadOnly).toLowerCase());

/** Values as long as nothing is saved: environment variables, otherwise defaults. */
const defaults = (): Settings => {
  const config = useRuntimeConfig();
  const text = (value: unknown, fallback = '') => (value ? String(value) : fallback);

  return {
    frigateUrl: text(config.frigateUrl),
    mqttUrl: text(config.mqttUrl),
    mqttUsername: text(config.mqttUsername),
    mqttPassword: text(config.mqttPassword),
    mqttTopicPrefix: text(config.mqttTopicPrefix, 'frigate'),
    identificationModel: DEFAULT_MODEL,
    frigateReadOnly: isReadOnlyLocked(),
    minSpeciesScore: MIN_SPECIES_SCORE,
    sureSpeciesScore: SURE_SPECIES_SCORE,
    visitGapMode: 'auto',
    visitGapSeconds: VISIT_GAP_SECONDS,
    retentionDays: 0,
    saveClips: true,
    clipRetentionDays: 30,
    pushContact: text(config.pushContact, 'mailto:admin@example.org'),
  };
};

// Stored values are validated here, in English: nobody reads these messages.
const { settingsSchema } = settingsSchemas(translator());
const shape = settingsSchema.shape;
// An unreadable setting (value from a previous version, edited by hand) is ignored, not the others.
const isValid = (key: string, value: unknown) => !!shape[key as keyof typeof shape]?.safeParse(value).success;

// Settings stored encrypted (see `secrets.ts`).
const SECRET_KEYS = new Set(['mqttPassword']);
const seal = (key: string, value: unknown) =>
  SECRET_KEYS.has(key) && typeof value === 'string' && value !== '' ? encryptSecret(value) : value;
/** The readable value of a stored setting, and whether it should be encrypted again (plain, or an older key). */
const open = (key: string, value: unknown) => {
  if (!SECRET_KEYS.has(key) || typeof value !== 'string' || value === '') return { value, stale: false };
  const opened = decryptSecret(value);
  // No key opens it (the root secret changed): ignored, as if never saved.
  return opened ? { value: opened.text, stale: opened.stale } : { value: undefined, stale: false };
};

const writeStored = (changes: Record<string, unknown>) => {
  const updatedAt = new Date();
  useDrizzle().transaction(tx => {
    for (const [key, plain] of Object.entries(changes)) {
      const value = seal(key, plain);
      tx.insert(settingTable)
        .values({ key, value, updatedAt })
        .onConflictDoUpdate({ target: settingTable.key, set: { value, updatedAt } })
        .run();
    }
  });
};

// Saved settings, without the defaults: a modified environment variable applies as long as the
// setting has never been saved.
const readStored = (): Partial<Settings> => {
  return Object.fromEntries(
    useDrizzle()
      .select()
      .from(settingTable)
      .all()
      .map(({ key, value }) => ({ key, value: open(key, value).value }))
      .filter(({ key, value }) => value !== undefined && isValid(key, value))
      .map(({ key, value }) => [key, value]),
  );
};

/** Encrypts again the secret settings stored in plain or with an older key. */
export const sealSettings = () => {
  const db = useDrizzle();
  let sealed = 0;
  for (const row of db.select().from(settingTable).all()) {
    const { value, stale } = open(row.key, row.value);
    if (!stale) continue;
    db.update(settingTable)
      .set({ value: seal(row.key, value) })
      .where(eq(settingTable.key, row.key))
      .run();
    sealed++;
  }
  return sealed;
};

let cache: Settings | undefined;

const stored = () => (cache ??= { ...defaults(), ...readStored() });

export const getSettings = (): Settings => (isReadOnlyLocked() ? { ...stored(), frigateReadOnly: true } : stored());

/** Whether the application must leave Frigate untouched: no sub-label written, no push notification sent. */
export const isFrigateReadOnly = () => getSettings().frigateReadOnly;

/** What can be shown to the administration: everything but the broker password. */
export const publicSettings = (): PublicSettings => {
  const { mqttPassword, ...rest } = getSettings();
  return { ...rest, mqttPasswordSet: mqttPassword !== '', frigateReadOnlyLocked: isReadOnlyLocked() };
};

type Listener = (_settings: Settings, _previous: Settings) => void;
const listeners = new Set<Listener>();

/** Signals a settings change (for example to reconnect to the broker). */
export const onSettingsChange = (listener: Listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** Saves already validated settings. An absent password stays unchanged. */
export const saveSettings = (update: Partial<SettingsUpdate>) => {
  const kept = stored().frigateReadOnly;
  const previous = getSettings();
  const changes = Object.fromEntries(Object.entries(update).filter(([, value]) => value !== undefined));
  // Forced by the environment: the saved choice is left as it is, for when the variable is removed.
  if (isReadOnlyLocked()) delete changes.frigateReadOnly;
  const next = settingsSchema.parse({ ...previous, ...changes });

  writeStored(changes);

  cache = isReadOnlyLocked() ? { ...next, frigateReadOnly: kept } : next;
  for (const listener of listeners) listener(next, previous);
  return next;
};

/** For tests: rereads the database on the next call. */
export const resetSettingsCache = () => {
  cache = undefined;
};
