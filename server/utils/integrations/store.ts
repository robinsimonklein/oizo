import { eq } from 'drizzle-orm';
import { integrationTable } from '../../database/schema';
import type { Translate } from '../../../shared/utils/locale';
import { useDrizzle } from '../drizzle';
import { TranslatedError } from '../i18n';
import { decryptSecret, encryptSecret } from '../secrets';

/** What is stored about a connected service. `config` belongs to the integration (credentials, tokens). */
export type IntegrationRow<Config> = {
  config: Partial<Config>;
  connectedAt: Date | null;
  lastError: string | null;
};

// The whole configuration is stored encrypted (credentials, tokens): `{ "encrypted": "enc:v1:…" }`.
type StoredConfig = { encrypted?: string } & Record<string, unknown>;

const sealConfig = (config: Record<string, unknown>): StoredConfig => ({
  encrypted: encryptSecret(JSON.stringify(config)),
});

/** The configuration as stored, readable; `stale` when it should be encrypted again (plain, or with an older key). */
export const openConfig = (stored: StoredConfig | null | undefined) => {
  if (!stored) return { config: {}, stale: false };
  if (typeof stored.encrypted !== 'string') return { config: stored, stale: true };
  const opened = decryptSecret(stored.encrypted);
  // No key opens it (the root secret changed): as if nothing was saved, the integration is set up again.
  if (!opened) return { config: {}, stale: false };
  return { config: JSON.parse(opened.text) as Record<string, unknown>, stale: opened.stale };
};

export const readIntegration = <Config>(key: string): IntegrationRow<Config> => {
  const row = useDrizzle().select().from(integrationTable).where(eq(integrationTable.key, key)).get();
  return {
    config: openConfig(row?.config).config as Partial<Config>,
    connectedAt: row?.connectedAt ?? null,
    lastError: row?.lastError ?? null,
  };
};

/** Merges `changes` into what is stored: `config` keys set to `undefined` are removed. */
export const writeIntegration = <Config>(
  key: string,
  changes: { config?: Partial<Config>; connectedAt?: Date | null; lastError?: string | null },
) => {
  const current = readIntegration<Config>(key);
  const config = Object.fromEntries(
    Object.entries({ ...current.config, ...changes.config }).filter(([, value]) => value !== undefined),
  );
  const row = {
    config: sealConfig(config),
    connectedAt: changes.connectedAt === undefined ? current.connectedAt : changes.connectedAt,
    lastError: changes.lastError === undefined ? current.lastError : changes.lastError,
    updatedAt: new Date(),
  };
  useDrizzle()
    .insert(integrationTable)
    .values({ key, ...row })
    .onConflictDoUpdate({ target: integrationTable.key, set: row })
    .run();
};

/** Encrypts again the integrations stored in plain or with an older key. */
export const sealIntegrations = () => {
  const db = useDrizzle();
  let sealed = 0;
  for (const row of db.select().from(integrationTable).all()) {
    const { config, stale } = openConfig(row.config);
    if (!stale) continue;
    db.update(integrationTable)
      .set({ config: sealConfig(config) })
      .where(eq(integrationTable.key, row.key))
      .run();
    sealed++;
  }
  return sealed;
};

/** An error as stored in `last_error`: a translation key when there is one, to show it in the reader's language. */
export const storedError = (error: unknown) =>
  JSON.stringify(
    error instanceof TranslatedError
      ? { key: error.key, params: error.params }
      : { message: error instanceof Error ? error.message : String(error) },
  );

/** The message of a stored error, in the language of `t`. */
export const storedErrorMessage = (stored: string | null, t: Translate) => {
  if (!stored) return null;
  try {
    const { key, params, message } = JSON.parse(stored) as {
      key?: string;
      params?: Record<string, unknown>;
      message?: string;
    };
    return key ? t(key, params) : (message ?? stored);
  } catch {
    return stored;
  }
};
