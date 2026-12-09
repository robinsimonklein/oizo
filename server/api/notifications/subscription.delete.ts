import { and, eq } from 'drizzle-orm';
import { defineHandler, HTTPError, readBody } from 'nitro/h3';
import { z } from 'zod';
import { pushSubscriptionTable } from '../../database/schema';

export default defineHandler(async event => {
  const { user } = await requireSession(event);
  const parsed = z.object({ endpoint: z.string().min(1) }).safeParse(await readBody(event));
  if (!parsed.success) throw new HTTPError({ status: 400, message: z.prettifyError(parsed.error) });

  useDrizzle()
    .delete(pushSubscriptionTable)
    .where(and(eq(pushSubscriptionTable.userId, user.id), eq(pushSubscriptionTable.endpoint, parsed.data.endpoint)))
    .run();
  return { ok: true };
});
