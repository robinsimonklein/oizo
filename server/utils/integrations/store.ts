import { eq } from 'drizzle-orm';
import { integrationTable } from '../../database/schema';
import type { Translate } from '../../../shared/utils/locale';
import { useDrizzle } from '../drizzle';
import { TranslatedError } from '../i18n';

/** What is stored about a connected service. `config` belongs to the integration (credentials, tokens). */
export type IntegrationRow<Config> = {
  config: Partial<Config>;
  connectedAt: Date | null;
  lastError: string | null;
};

export const readIntegration = <Config>(key: string): IntegrationRow<Config> => {
  const row = useDrizzle().select().from(integrationTable).where(eq(integrationTable.key, key)).get();
  return {
    config: (row?.config ?? {}) as Partial<Config>,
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
    config,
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
