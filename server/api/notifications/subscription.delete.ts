import { and, eq } from 'drizzle-orm';
import { defineHandler, readValidatedBody } from 'nitro/h3';
import { z } from 'zod';
import { pushSubscriptionTable } from '../../database/schema';

export default defineHandler(async event => {
  const { user } = await requireSession(event, { own: true });
  const parsed = await readValidatedBody(event, z.object({ endpoint: z.string().min(1) }));

  useDrizzle()
    .delete(pushSubscriptionTable)
    .where(and(eq(pushSubscriptionTable.userId, user.id), eq(pushSubscriptionTable.endpoint, parsed.endpoint)))
    .run();
  return { ok: true };
});
