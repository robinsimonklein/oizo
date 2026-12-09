import { defineHandler, readBody } from 'nitro/h3';
import { z } from 'zod';
import { testBroker } from '../../utils/mqtt';

const bodySchema = z.object({
  mqttUrl: z.url({ protocol: /^(mqtts?|wss?)$/ }),
  mqttUsername: z.string().default(''),
  // Absent: the one already saved.
  mqttPassword: z.string().optional(),
});

/** Tries a broker without saving it. */
export default defineHandler(async event => {
  await requireAdmin(event);

  const body = bodySchema.safeParse(await readBody(event));
  const t = translatorFor(event);
  if (!body.success) return { ok: false, error: t('validation.mqttUrl') };

  const { mqttUrl, mqttUsername, mqttPassword } = body.data;
  const error = await testBroker(mqttUrl, mqttUsername, mqttPassword ?? getSettings().mqttPassword, t);
  return error ? { ok: false, error } : { ok: true };
});
