import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { consola } from 'consola';
import { useRuntimeConfig } from 'nitro/runtime-config';

// Oizo's secrets come from one root: `NUXT_APP_SECRET` (Nuxt's `runtimeConfig.appSecret`), from which each use gets
// its own key, derived like Nuxt's `deriveSecret` (HKDF-SHA256, salt "nuxt", the purpose as info). Without it, Oizo
// still works out of the box: the root is `NUXT_AUTH_SECRET`, otherwise a secret generated once next to the database
// (`auth-secret`, in the `/data` volume), and a warning recommends setting `NUXT_APP_SECRET`.

// Nuxt's minimum for `appSecret`.
const MIN_LENGTH = 32;
const SALT = 'nuxt';
const PREFIX = 'enc:v1:';
const IV_LENGTH = 12;
const TAG_LENGTH = 16;
const PURPOSE = 'oizo:secrets';

/** `runtimeConfig.appSecret` when it is usable, as Nuxt checks it. */
export const appSecret = () => {
  const { appSecret: value } = useRuntimeConfig() as { appSecret?: unknown };
  return typeof value === 'string' && value.length >= MIN_LENGTH ? value : null;
};

const secretFile = () => join(dirname(String(useRuntimeConfig().dbFileName)), 'auth-secret');

/** The secret generated next to the database, created the first time it is asked for. */
export const generatedSecret = () => {
  const file = secretFile();
  if (!existsSync(file)) {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, randomBytes(32).toString('base64'), { mode: 0o600 });
  }
  return readFileSync(file, 'utf8').trim();
};

/** The secret better-auth signs sessions with. */
export const authSecret = () => {
  const { authSecret: configured } = useRuntimeConfig();
  if (configured) return String(configured);
  // An installation that already has its generated secret keeps it, so its sessions survive `NUXT_APP_SECRET`.
  const root = appSecret();
  if (root && !existsSync(secretFile())) return deriveSecretSync(root, 'oizo:auth');
  return generatedSecret();
};

/** A key for one purpose, derived from a root secret: Nuxt's `deriveSecret`, as raw bytes and synchronous. */
export const deriveSecretSync = (root: string, purpose: string) =>
  Buffer.from(hkdfSync('sha256', root, SALT, purpose, 32)).toString('hex');

const keys = new Map<string, Buffer>();
const keyOf = (root: string) => {
  let key = keys.get(root);
  if (!key) keys.set(root, (key = Buffer.from(deriveSecretSync(root, PURPOSE), 'hex')));
  return key;
};

/** The roots secrets may have been encrypted with, the current one first. */
const roots = () => {
  const { authSecret: configured } = useRuntimeConfig();
  const root = appSecret();
  const fallbacks = [configured ? String(configured) : null, existsSync(secretFile()) ? generatedSecret() : null];
  const current = root ?? fallbacks.find(Boolean) ?? generatedSecret();
  return [...new Set([current, ...fallbacks].filter((value): value is string => !!value))];
};

let warned = false;
const warnWithoutAppSecret = () => {
  if (warned || appSecret()) return;
  warned = true;
  consola
    .withTag('secrets')
    .warn(
      'NUXT_APP_SECRET is not set: stored secrets are encrypted with a key kept next to the database. Set it to the output of `openssl rand -base64 32`.',
    );
};

export const isEncrypted = (value: unknown): value is string => typeof value === 'string' && value.startsWith(PREFIX);

/** Encrypts a text (AES-256-GCM) with the current key. */
export const encryptSecret = (text: string) => {
  warnWithoutAppSecret();
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv('aes-256-gcm', keyOf(roots()[0]!), iv);
  const encrypted = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  return PREFIX + Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64');
};

/**
 * Decrypts what `encryptSecret` produced, with the current key or a previous one (`stale`: to encrypt again). A plain
 * value from before encryption comes back as it is, also `stale`. `null` when no key opens it.
 */
export const decryptSecret = (value: string): { text: string; stale: boolean } | null => {
  if (!isEncrypted(value)) return { text: value, stale: true };
  const data = Buffer.from(value.slice(PREFIX.length), 'base64');
  const iv = data.subarray(0, IV_LENGTH);
  const tag = data.subarray(IV_LENGTH, IV_LENGTH + TAG_LENGTH);
  const encrypted = data.subarray(IV_LENGTH + TAG_LENGTH);
  for (const [index, root] of roots().entries()) {
    try {
      const decipher = createDecipheriv('aes-256-gcm', keyOf(root), iv);
      decipher.setAuthTag(tag);
      const text = Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
      return { text, stale: index > 0 };
    } catch {
      // Not this key: the next one.
    }
  }
  return null;
};

/** For tests: the warning can show again. */
export const resetSecretsWarning = () => {
  warned = false;
};
