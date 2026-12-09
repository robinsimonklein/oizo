import { eq } from 'drizzle-orm';
import { defineHandler, getRouterParam, readBody } from 'nitro/h3';
import { z } from 'zod';
import { detectionTable, speciesTable } from '../../../database/schema';

const bodySchema = z.object({ detectionId: z.string().nullable() });

/** Pins the image that illustrates the species, or goes back to the best recognized one (`null`). For the whole household. */
export default defineHandler(async event => {
  await requireSession(event);

  const body = bodySchema.safeParse(await readBody(event));
  if (!body.success) throw httpError(event, 400, 'errors.imageInvalid');

  const db = useDrizzle();
  const { detectionId } = body.data;
  if (detectionId && !db.select().from(detectionTable).where(eq(detectionTable.id, detectionId)).get()) {
    throw httpError(event, 404, 'errors.imageNotFound');
  }
  const id = Number(getRouterParam(event, 'id')) || 0;
  const updated = db
    .update(speciesTable)
    .set({ coverDetectionId: detectionId })
    .where(eq(speciesTable.id, id))
    .returning()
    .get();
  if (!updated) throw httpError(event, 404, 'errors.speciesNotFound');
  return { ok: true };
});
