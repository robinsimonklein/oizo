import { defineHandler, getValidatedRouterParams, readValidatedBody } from 'nitro/h3';
import { z } from 'zod';
import { roleSchema } from '../../../../shared/utils/account';
import { changeRole } from '../../../utils/roles';

const bodySchema = z.object({ role: roleSchema });
// better-auth's identifiers are texts, unlike the other tables'.
const paramsSchema = z.object({ id: z.string().min(1) });

/** Changes what an account may do. It applies to its open sessions at once. */
export default defineHandler(async event => {
  await requireAdmin(event);
  const { id } = await getValidatedRouterParams(event, paramsSchema);
  const { role } = await readValidatedBody(event, bodySchema);

  const result = changeRole(id, role);
  if (result === 'notFound') throw httpError(event, 404, 'errors.accountNotFound');
  if (result === 'lastAdmin') throw httpError(event, 409, 'errors.lastAdmin');
  return { ok: true };
});
