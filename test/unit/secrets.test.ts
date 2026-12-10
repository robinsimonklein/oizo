import { eq } from 'drizzle-orm';
import { useRuntimeConfig } from 'nitro/runtime-config';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { integrationTable, settingTable } from '../../server/database/schema';
import { configProblems } from '../../server/plugins/00.config';
import { useDrizzle } from '../../server/utils/drizzle';
import { readIntegration, sealIntegrations, writeIntegration } from '../../server/utils/integrations/store';
import { authSecret, decryptSecret, deriveSecretSync, encryptSecret } from '../../server/utils/secrets';
import { getSettings, resetSettingsCache, saveSettings, sealSettings } from '../../server/utils/settings';

const config = useRuntimeConfig() as Record<string, unknown>;
const testSecret = config.appSecret;
const OTHER_SECRET = 'another-root-secret-of-32-characters';

const rawIntegration = () => useDrizzle().select().from(integrationTable).get()?.config;
const rawSetting = (key: string) =>
  useDrizzle().select().from(settingTable).where(eq(settingTable.key, key)).get()?.value;

beforeEach(() => {
  useDrizzle().delete(integrationTable).run();
  useDrizzle().delete(settingTable).run();
  resetSettingsCache();
});
afterEach(() => {
  config.appSecret = testSecret;
});

describe('root secret', () => {
  it('is required, and leftover NUXT_ variables are named with their new name', () => {
    expect(configProblems({})).toEqual([]);
    config.appSecret = 'too short';
    expect(configProblems({})).toEqual([expect.stringContaining('OIZO_APP_SECRET is required')]);

    config.appSecret = testSecret;
    expect(configProblems({ NUXT_DB_FILE_NAME: '/data/db.sqlite', NUXT_APP_SECRET: 'x', NUXT_PUBLIC_X: 'y' })).toEqual([
      expect.stringContaining('NUXT_DB_FILE_NAME → OIZO_DB_FILE_NAME, NUXT_APP_SECRET → OIZO_APP_SECRET.'),
    ]);
  });

  it('derives keys like Nuxt’s deriveSecret: HKDF-SHA256, salt "nuxt", one per purpose', async () => {
    const { webcrypto } = await import('node:crypto');
    const encode = (text: string) => new TextEncoder().encode(text);
    const key = await webcrypto.subtle.importKey('raw', encode(OTHER_SECRET), 'HKDF', false, ['deriveBits']);
    const bits = await webcrypto.subtle.deriveBits(
      { name: 'HKDF', hash: 'SHA-256', salt: encode('nuxt'), info: encode('oizo:auth') },
      key,
      256,
    );
    config.appSecret = OTHER_SECRET;
    expect(authSecret()).toBe(Buffer.from(bits).toString('hex'));
    expect(deriveSecretSync(OTHER_SECRET, 'oizo:secrets')).not.toBe(authSecret());
  });

  it('encrypts with a fresh nonce each time and refuses a tampered value or another root', () => {
    const first = encryptSecret('hunter2');
    expect(first).toMatch(/^enc:v1:/);
    expect(first).not.toContain('hunter2');
    expect(encryptSecret('hunter2')).not.toBe(first);
    expect(decryptSecret(first)).toEqual({ text: 'hunter2', stale: false });

    const bytes = Buffer.from(first.slice('enc:v1:'.length), 'base64');
    bytes[bytes.length - 1]! ^= 1;
    expect(decryptSecret(`enc:v1:${bytes.toString('base64')}`)).toBeNull();

    config.appSecret = OTHER_SECRET;
    expect(decryptSecret(first)).toBeNull();
  });
});

describe('stored secrets', () => {
  it('keeps integration credentials and tokens encrypted in the database', () => {
    writeIntegration('netatmo', { config: { clientSecret: 'hunter2', refreshToken: 'token' } });
    expect(JSON.stringify(rawIntegration())).not.toContain('hunter2');
    expect(readIntegration('netatmo').config).toEqual({ clientSecret: 'hunter2', refreshToken: 'token' });

    // Another root secret: the integration is to set up again, nothing breaks.
    config.appSecret = OTHER_SECRET;
    expect(readIntegration('netatmo').config).toEqual({});
  });

  it('keeps the broker password encrypted in the database', () => {
    saveSettings({ mqttPassword: 'hunter2', mqttUsername: 'oizo' });
    expect(rawSetting('mqttPassword')).toMatch(/^enc:v1:/);
    expect(rawSetting('mqttUsername')).toBe('oizo');
    resetSettingsCache();
    expect(getSettings().mqttPassword).toBe('hunter2');
  });

  it('encrypts at startup what was stored in plain', () => {
    const db = useDrizzle();
    const now = new Date();
    db.insert(settingTable).values({ key: 'mqttPassword', value: 'hunter2', updatedAt: now }).run();
    db.insert(integrationTable)
      .values({ key: 'netatmo', config: { clientSecret: 'hunter2' }, updatedAt: now })
      .run();

    expect(sealSettings() + sealIntegrations()).toBe(2);
    expect(rawSetting('mqttPassword')).toMatch(/^enc:v1:/);
    expect(JSON.stringify(rawIntegration())).not.toContain('hunter2');
    resetSettingsCache();
    expect(getSettings().mqttPassword).toBe('hunter2');
    expect(readIntegration('netatmo').config).toEqual({ clientSecret: 'hunter2' });
    // Nothing left to do.
    expect(sealSettings() + sealIntegrations()).toBe(0);
  });
});
