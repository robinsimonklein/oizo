import { consola } from 'consola';
import { definePlugin } from 'nitro';
import { checkStorage } from '../utils/storage-check';

const logger = consola.withTag('storage');

// After migrations: clearly reports a changed or emptied folder rather than silently starting from scratch.
export default definePlugin(() => {
  if (import.meta.dev || import.meta.prerender) return;

  // The folders themselves are listed in the startup banner (`05.banner.ts`).
  const { problems, modelLost } = checkStorage();
  for (const problem of [...problems, ...(modelLost ? [modelLost] : [])]) logger.warn(problem);
});
