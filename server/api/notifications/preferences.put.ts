import { defineHandler, readValidatedBody } from 'nitro/h3';
import { preferenceSchema } from '../../../shared/utils/notification';
import { notificationPreferenceTable } from '../../database/schema';

export default defineHandler(async event => {
  const { user } = await requireSession(event, { own: true });
  const parsed = await readValidatedBody(event, preferenceSchema);

  const values = { ...parsed, userId: user.id };
  useDrizzle()
    .insert(notificationPreferenceTable)
    .values(values)
    .onConflictDoUpdate({ target: notificationPreferenceTable.userId, set: parsed })
    .run();
  return parsed;
});
