import { defineHandler, readBody } from 'nitro/h3';
import { z } from 'zod';
import { checkFrigate } from '../../utils/frigate';

const bodySchema = z.object({ frigateUrl: z.url({ protocol: /^https?$/ }) });

/** Tries a Frigate address without saving it: its version and cameras, or the error. */
export default defineHandler(async event => {
  await requireAdmin(event);

  const body = bodySchema.safeParse(await readBody(event));
  const t = translatorFor(event);
  if (!body.success) return { ok: false as const, error: t('validation.httpUrl') };
  return checkFrigate(body.data.frigateUrl, t);
});
