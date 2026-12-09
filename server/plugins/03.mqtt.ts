import { definePlugin } from 'nitro';
import { brokerKey, startIngestion, stopIngestion } from '../utils/mqtt';
import { onSettingsChange } from '../utils/settings';

// Listens to Frigate's detections, and reconnects when the administration changes the broker or Frigate.
export default definePlugin(nitroApp => {
  if (import.meta.prerender) return;

  startIngestion();
  onSettingsChange((settings, previous) => {
    if (brokerKey(settings) !== brokerKey(previous)) startIngestion();
  });

  nitroApp.hooks.hook('close', stopIngestion);
});
