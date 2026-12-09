import { consola } from 'consola';
import { definePlugin } from 'nitro';
import { checkStorage } from '../utils/storage-check';

const logger = consola.withTag('storage');

// After migrations: clearly reports a changed or emptied folder rather than silently starting from scratch.
export default definePlugin(() => {
  if (import.meta.dev || import.meta.prerender) return;

  const { database, media, cache, problems } = checkStorage();
  logger.info(`Database: ${database} · media: ${media} · cache: ${cache}`);
  for (const problem of problems) logger.warn(problem);
});
