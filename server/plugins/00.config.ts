import { consola } from 'consola';
import { definePlugin } from 'nitro';
import { useRuntimeConfig } from 'nitro/runtime-config';
import { APP_SECRET_MIN_LENGTH, appSecret } from '../utils/secrets';

/** `dbFileName` → `OIZO_DB_FILE_NAME`. */
const envName = (prefix: string, key: string) => prefix + key.replace(/[A-Z]/g, letter => `_${letter}`).toUpperCase();

/**
 * What prevents a correct start: no root secret, or variables still named with Nuxt's prefix, which Oizo no longer
 * reads (`runtimeConfig.nitro.envPrefix` is `OIZO_`). Exported for tests.
 */
export const configProblems = (env: Record<string, string | undefined> = process.env) => {
  const problems: string[] = [];
  const keys = Object.keys(useRuntimeConfig()).filter(key => !['app', 'nitro', 'public'].includes(key));
  const renamed = [...new Set([...keys, 'appSecret'])].filter(key => env[envName('NUXT_', key)] !== undefined);
  if (renamed.length)
    problems.push(
      `Rename these variables, Oizo no longer reads the NUXT_ prefix: ${renamed
        .map(key => `${envName('NUXT_', key)} → ${envName('OIZO_', key)}`)
        .join(', ')}.`,
    );
  if (!appSecret())
    problems.push(
      `OIZO_APP_SECRET is required (at least ${APP_SECRET_MIN_LENGTH} characters): set it to the output of \`openssl rand -base64 32\`, and keep it.`,
    );
  return problems;
};

// Before anything else: a server that would run with a wrong database or no secret does not start.
export default definePlugin(() => {
  if (import.meta.prerender) return;
  const problems = configProblems();
  if (!problems.length) return;
  for (const problem of problems) consola.withTag('config').error(problem);
  process.exit(1);
});
