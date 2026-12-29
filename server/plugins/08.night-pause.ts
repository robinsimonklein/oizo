import { definePlugin } from 'nitro';

// A pause that ended while the application was stopped is over at start-up, without waiting for the task's first minute.
export default definePlugin(nitroApp => {
  if (import.meta.prerender) return;
  applyNightPauseSoon();
  onSettingsChange((settings, previous) => void nightPauseSettingsChanged(settings, previous));
  nitroApp.hooks.hook('close', stopNightPause);
});
