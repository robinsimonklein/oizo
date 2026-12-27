import { defineHandler, readValidatedBody } from 'nitro/h3';
import { z } from 'zod';
import { camerasChanged } from '../../utils/events';
import { applyNightPauseSoon } from '../../utils/night-pause';

const bodySchema = z.object({ frigateName: z.string().min(1).max(100), siteId: z.number().int().positive() });

/** Puts a Frigate camera on a site. Its past visits stay on the old site. */
export default defineHandler(async event => {
  await requireAdmin(event);

  const body = await readValidatedBody(event, bodySchema, refusedAs(event, 'errors.cameraOrSiteInvalid'));

  const site = await useDrizzle().query.siteTable.findFirst({ where: { id: body.siteId } });
  if (!site) throw httpError(event, 404, 'errors.siteNotFound');

  const id = assignCamera(body.frigateName, site.id);
  camerasChanged();
  applyNightPauseSoon();
  return { id };
});
