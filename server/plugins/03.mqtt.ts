import { definePlugin } from 'nitro';

// Listens to Frigate's detections, and reconnects when the administration changes the broker or Frigate.
export default definePlugin(nitroApp => {
  if (import.meta.prerender) return;

  startIngestion();
  onSettingsChange((settings, previous) => {
    if (brokerKey(settings) !== brokerKey(previous)) startIngestion();
  });

  nitroApp.hooks.hook('close', stopIngestion);
});
