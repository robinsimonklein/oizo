import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { consola } from 'consola';
import { definePlugin } from 'nitro';
import { useRuntimeConfig } from 'nitro/runtime-config';
import { useStorage } from 'nitro/storage';
import fsDriver from 'unstorage/drivers/fs';

const logger = consola.withTag('storage');

// Nitro's cache (`defineCachedFunction`, `useStorage('cache')`) lives on disk, in the cache folder: it survives
// restarts and can be placed on its own volume. Without this, Nitro keeps it in memory.
export default definePlugin(() => {
  if (import.meta.prerender) return;

  // A database that does not exist yet is created: on an existing installation, this is the sign of a changed path.
  const database = String(useRuntimeConfig().dbFileName);
  if (!existsSync(database))
    logger.warn(`No database at ${database}: a new one is created. First start, or did OIZO_DB_FILE_NAME change?`);

  mkdirSync(cacheDir(), { recursive: true });
  // Before anything reads or writes there.
  try {
    const moved = moveOldCache();
    if (moved.length) logger.info(`Cache moved from the data volume to ${cacheDir()}: ${moved.join(', ')}`);
  } catch (error) {
    logger.warn(`Could not move the cache to ${cacheDir()}, what is left stays in the data volume: ${error}`);
  }
  useStorage().mount('cache', fsDriver({ base: join(cacheDir(), 'nitro') }));
});
