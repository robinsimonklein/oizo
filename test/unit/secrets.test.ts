import { existsSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { eq } from 'drizzle-orm';
import { useRuntimeConfig } from 'nitro/runtime-config';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { integrationTable, settingTable } from '../../server/database/schema';
import { useDrizzle } from '../../server/utils/drizzle';
import { readIntegration, sealIntegrations, writeIntegration } from '../../server/utils/integrations/store';
import {
  authSecret,
  decryptSecret,
  deriveSecretSync,
  encryptSecret,
  generatedSecret,
} from '../../server/utils/secrets';
import { getSettings, resetSettingsCache, saveSettings, sealSettings } from '../../server/utils/settings';

const config = useRuntimeConfig() as Record<string, unknown>;
const APP_SECRET = 'a'.repeat(16) + 'b'.repeat(16) + 'c'.repeat(8);
const secretFile = () => join(dirname(String(config.dbFileName)), 'auth-secret');

const rawIntegration = () => useDrizzle().select().from(integrationTable).get()?.config;
const rawSetting = (key: string) =>
  useDrizzle().select().from(settingTable).where(eq(settingTable.key, key)).get()?.value;

beforeEach(() => {
  useDrizzle().delete(integrationTable).run();
  useDrizzle().delete(settingTable).run();
  rmSync(secretFile(), { force: true });
  resetSettingsCache();
});
afterEach(() => {
  delete config.appSecret;
  delete config.authSecret;
});

describe('secrets', () => {
  it('encrypts with a fresh nonce each time and refuses a tampered value', () => {
    config.appSecret = APP_SECRET;
    const first = encryptSecret('hunter2');
    expect(first).toMatch(/^enc:v1:/);
    expect(first).not.toContain('hunter2');
    expect(encryptSecret('hunter2')).not.toBe(first);
    expect(decryptSecret(first)).toEqual({ text: 'hunter2', stale: false });

    const bytes = Buffer.from(first.slice('enc:v1:'.length), 'base64');
    bytes[bytes.length - 1]! ^= 1;
    expect(decryptSecret(`enc:v1:${bytes.toString('base64')}`)).toBeNull();
  });

  it('derives keys like Nuxt’s deriveSecret: HKDF-SHA256, salt "nuxt", one per purpose', async () => {
    const { webcrypto } = await import('node:crypto');
    const key = await webcrypto.subtle.importKey('raw', new TextEncoder().encode(APP_SECRET), 'HKDF', false, [
      'deriveBits',
    ]);
    const bits = await webcrypto.subtle.deriveBits(
      { name: 'HKDF', hash: 'SHA-256', salt: new TextEncoder().encode('nuxt'), info: new TextEncoder().encode('x') },
      key,
      256,
    );
    expect(deriveSecretSync(APP_SECRET, 'x')).toBe(Buffer.from(bits).toString('hex'));
    expect(deriveSecretSync(APP_SECRET, 'y')).not.toBe(deriveSecretSync(APP_SECRET, 'x'));
  });

  it('works without NUXT_APP_SECRET, then moves to it when it is set', () => {
    // No root secret configured: the one generated next to the database.
    const before = encryptSecret('hunter2');
    expect(existsSync(secretFile())).toBe(true);

    config.appSecret = APP_SECRET;
    // Still readable, with the previous key: to encrypt again.
    expect(decryptSecret(before)).toEqual({ text: 'hunter2', stale: true });
    expect(decryptSecret(encryptSecret('hunter2'))).toEqual({ text: 'hunter2', stale: false });
  });

  it('keeps the sessions of an installation that already has its generated secret', () => {
    const generated = generatedSecret();
    config.appSecret = APP_SECRET;
    expect(authSecret()).toBe(generated);

    rmSync(secretFile());
    expect(authSecret()).toBe(deriveSecretSync(APP_SECRET, 'oizo:auth'));
    config.authSecret = 'configured';
    expect(authSecret()).toBe('configured');
  });
});

describe('stored secrets', () => {
  it('keeps integration credentials and tokens encrypted in the database', () => {
    config.appSecret = APP_SECRET;
    writeIntegration('netatmo', { config: { clientSecret: 'hunter2', refreshToken: 'token' } });
    expect(JSON.stringify(rawIntegration())).not.toContain('hunter2');
    expect(readIntegration('netatmo').config).toEqual({ clientSecret: 'hunter2', refreshToken: 'token' });
  });

  it('keeps the broker password encrypted in the database', () => {
    config.appSecret = APP_SECRET;
    saveSettings({ mqttPassword: 'hunter2', mqttUsername: 'oizo' });
    expect(rawSetting('mqttPassword')).toMatch(/^"?enc:v1:/);
    expect(rawSetting('mqttUsername')).toBe('oizo');
    resetSettingsCache();
    expect(getSettings().mqttPassword).toBe('hunter2');
  });

  it('encrypts at startup what was stored in plain or with an older key', () => {
    const db = useDrizzle();
    const now = new Date();
    db.insert(settingTable).values({ key: 'mqttPassword', value: 'hunter2', updatedAt: now }).run();
    db.insert(integrationTable)
      .values({ key: 'netatmo', config: { clientSecret: 'hunter2' }, updatedAt: now })
      .run();

    config.appSecret = APP_SECRET;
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
