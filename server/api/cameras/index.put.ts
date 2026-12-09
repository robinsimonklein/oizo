import { defineHandler, readBody } from 'nitro/h3';
import { z } from 'zod';

const bodySchema = z.object({ frigateName: z.string().min(1).max(100), siteId: z.number().int().positive() });

/** Puts a Frigate camera on a site. Its past visits stay on the old site. */
export default defineHandler(async event => {
  await requireAdmin(event);

  const body = bodySchema.safeParse(await readBody(event));
  if (!body.success) throw httpError(event, 400, 'errors.cameraOrSiteInvalid');

  const site = await useDrizzle().query.siteTable.findFirst({ where: { id: body.data.siteId } });
  if (!site) throw httpError(event, 404, 'errors.siteNotFound');

  return { id: assignCamera(body.data.frigateName, site.id) };
});
