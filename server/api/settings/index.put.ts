import { defineHandler, HTTPError, readBody } from 'nitro/h3';
import { z } from 'zod';
import { sameBroker, settingsSchemas } from '../../../shared/utils/settings';

/** Saves part of the settings: the others keep their value. */
export default defineHandler(async event => {
  await requireAdmin(event);

  const body = await readBody(event);
  // The password is not carried over: when absent, it stays unchanged.
  const current = { ...getSettings(), mqttPassword: undefined };
  const { settingsUpdateSchema } = settingsSchemas(translatorFor(event));
  const update = settingsUpdateSchema.safeParse({ ...current, ...(typeof body === 'object' ? body : {}) });
  if (!update.success) throw new HTTPError({ status: 400, message: z.prettifyError(update.error) });

  // The saved password only goes to the broker it was saved for: another broker without a password gets none.
  const changes = { ...update.data };
  const savedUrl = getSettings().mqttUrl;
  if (changes.mqttPassword === undefined && changes.mqttUrl !== savedUrl && !sameBroker(changes.mqttUrl, savedUrl))
    changes.mqttPassword = '';
  saveSettings(changes);
  return publicSettings();
});
