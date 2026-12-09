import { defineHandler, HTTPError, readBody } from 'nitro/h3';
import { z } from 'zod';
import { preferenceSchema } from '../../../shared/utils/notification';
import { notificationPreferenceTable } from '../../database/schema';

export default defineHandler(async event => {
  const { user } = await requireSession(event);
  const parsed = preferenceSchema.safeParse(await readBody(event));
  if (!parsed.success) throw new HTTPError({ status: 400, message: z.prettifyError(parsed.error) });

  const values = { ...parsed.data, userId: user.id };
  useDrizzle()
    .insert(notificationPreferenceTable)
    .values(values)
    .onConflictDoUpdate({ target: notificationPreferenceTable.userId, set: parsed.data })
    .run();
  return parsed.data;
});
