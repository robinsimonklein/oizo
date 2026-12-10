import { consola } from 'consola';
import { count } from 'drizzle-orm';
import { definePlugin } from 'nitro';
import { useRuntimeConfig } from 'nitro/runtime-config';
import { userTable } from '../database/schema';
import { bannerMessage, listenAddress } from '../utils/banner';
import { hasModel } from '../utils/classifier';
import { cacheDir } from '../utils/dirs';
import { useDrizzle } from '../utils/drizzle';
import { mediaDir } from '../utils/media-store';
import { selectedTier } from '../utils/model-catalog';
import { getSettings, isReadOnlyLocked } from '../utils/settings';

// Last plugin: once the configuration is checked and the database migrated, says what this instance is and where its
// data lives. Without a terminal (Docker, Dokploy), consola writes it without colors.
export default definePlugin(() => {
  if (import.meta.prerender) return;

  const config = useRuntimeConfig();
  const settings = getSettings();
  const tier = selectedTier();
  // In dev, the schema may not be pushed yet: the banner does not prevent the start.
  let users = 1;
  try {
    users = useDrizzle().select({ total: count() }).from(userTable).get()?.total ?? 0;
  } catch {
    // Unknown: the "open /setup" hint is left out.
  }

  consola.box({
    title: ` Oizo v${config.public.version} `,
    message: bannerMessage({
      version: String(config.public.version),
      mode: import.meta.dev ? 'development' : 'production',
      node: process.versions.node,
      // In dev, Nuxt prints its own address (and may pick another port).
      address: import.meta.dev ? undefined : listenAddress(),
      publicUrl: config.authUrl ? String(config.authUrl) : undefined,
      database: String(config.dbFileName),
      media: mediaDir(),
      cache: cacheDir(),
      mqttUrl: settings.mqttUrl,
      topic: `${settings.mqttTopicPrefix}/events`,
      frigateUrl: settings.frigateUrl,
      readOnly: settings.frigateReadOnly,
      readOnlyLocked: isReadOnlyLocked(),
      model: tier,
      modelReady: hasModel(tier),
      setupNeeded: users === 0,
    }),
    style: { borderColor: 'green', borderStyle: 'rounded' },
  });
});
