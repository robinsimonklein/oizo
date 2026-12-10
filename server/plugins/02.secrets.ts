import { consola } from 'consola';
import { definePlugin } from 'nitro';
import { sealIntegrations } from '../utils/integrations/store';
import { sealSettings } from '../utils/settings';

// Secrets stored before encryption, or with a previous root secret, are encrypted again with the current key.
export default definePlugin(() => {
  if (import.meta.prerender) return;
  try {
    const sealed = sealSettings() + sealIntegrations();
    if (sealed) consola.withTag('secrets').info(`${sealed} stored secret(s) encrypted with the current key`);
  } catch (error) {
    // In dev, before `pnpm db:push`.
    consola.withTag('secrets').error(error);
  }
});
