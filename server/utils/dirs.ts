import { dirname, join } from 'node:path';
import { useRuntimeConfig } from 'nitro/runtime-config';

/** The database and the authentication secret: small, precious, to be backed up. */
export const dataDir = () => dirname(String(useRuntimeConfig().dbFileName));

/**
 * What can be downloaded or computed again (identification model, Nitro cache): `NUXT_CACHE_DIR`, otherwise `cache/` in
 * the data volume. No need to back it up.
 */
export const cacheDir = () => {
  const { cacheDir: configured } = useRuntimeConfig() as { cacheDir?: string };
  return configured || join(dataDir(), 'cache');
};

/** The identification model, in the cache folder. */
export const modelsDir = () => join(cacheDir(), 'models');
