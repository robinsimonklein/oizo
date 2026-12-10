import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';
import { useRuntimeConfig } from 'nitro/runtime-config';

// Oizo has one root secret, `OIZO_APP_SECRET` (Nuxt's `runtimeConfig.appSecret`), required: every key is derived
// from it like Nuxt's `deriveSecret` does (HKDF-SHA256, salt "nuxt", the purpose as info): sessions (better-auth) and
// the encryption of stored secrets. In dev, Nuxt generates one in `.nuxt/app-secret` when none is set.

/** Nuxt's minimum for `appSecret`. */
export const APP_SECRET_MIN_LENGTH = 32;
const SALT = 'nuxt';
const PREFIX = 'enc:v1:';
const IV_LENGTH = 12;
const TAG_LENGTH = 16;

/** `runtimeConfig.appSecret` when it is usable, as Nuxt checks it; `null` otherwise. */
export const appSecret = () => {
  const { appSecret: value } = useRuntimeConfig() as { appSecret?: unknown };
  return typeof value === 'string' && value.length >= APP_SECRET_MIN_LENGTH ? value : null;
};

const rootSecret = () => {
  const root = appSecret();
  // Checked at startup (`00.config.ts`): only reached by a misconfigured server.
  if (!root) throw new Error('OIZO_APP_SECRET is not set');
  return root;
};

/** A key for one purpose, derived from a root secret: Nuxt's `deriveSecret`, synchronous. Hex, 32 bytes. */
export const deriveSecretSync = (root: string, purpose: string) =>
  Buffer.from(hkdfSync('sha256', root, SALT, purpose, 32)).toString('hex');

/** The secret better-auth signs sessions with. */
export const authSecret = () => deriveSecretSync(rootSecret(), 'oizo:auth');

const keys = new Map<string, Buffer>();
const encryptionKey = () => {
  const root = rootSecret();
  let key = keys.get(root);
  if (!key) keys.set(root, (key = Buffer.from(deriveSecretSync(root, 'oizo:secrets'), 'hex')));
  return key;
};

export const isEncrypted = (value: unknown): value is string => typeof value === 'string' && value.startsWith(PREFIX);

/** Encrypts a text (AES-256-GCM). */
export const encryptSecret = (text: string) => {
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  return PREFIX + Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64');
};

/**
 * Decrypts what `encryptSecret` produced. A plain value, stored before encryption, comes back as it is and `stale`
 * (to encrypt). `null` when the key does not open it: tampered, or encrypted with another root secret.
 */
export const decryptSecret = (value: string): { text: string; stale: boolean } | null => {
  if (!isEncrypted(value)) return { text: value, stale: true };
  const data = Buffer.from(value.slice(PREFIX.length), 'base64');
  try {
    const decipher = createDecipheriv('aes-256-gcm', encryptionKey(), data.subarray(0, IV_LENGTH));
    decipher.setAuthTag(data.subarray(IV_LENGTH, IV_LENGTH + TAG_LENGTH));
    const text = Buffer.concat([decipher.update(data.subarray(IV_LENGTH + TAG_LENGTH)), decipher.final()]);
    return { text: text.toString('utf8'), stale: false };
  } catch {
    return null;
  }
};
