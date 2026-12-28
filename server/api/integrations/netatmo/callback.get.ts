import { defineHandler, getValidatedQuery, redirect } from 'nitro/h3';
import { z } from 'zod';
import { connectNetatmo } from '../../../utils/integrations/netatmo';

// Anything else than one text (a repeated parameter) counts as absent: the state check refuses it.
const text = z.string().optional().catch(undefined);
const querySchema = z.object({ code: text, state: text, error: text });

/** Back from Netatmo: the outcome is shown on the service's page. */
export default defineHandler(async event => {
  await requireAdmin(event);
  try {
    await connectNetatmo(await getValidatedQuery(event, querySchema));
    return redirect('/settings/integrations/netatmo?outcome=connected');
  } catch (failure) {
    const message = errorMessage(failure, translatorFor(event));
    return redirect(`/settings/integrations/netatmo?outcome=error&message=${encodeURIComponent(message)}`);
  }
});
