import { defineHandler, getValidatedQuery, redirect } from 'nitro/h3';
import { z } from 'zod';
import { connectInaturalist } from '../../../utils/integrations/inaturalist';

// Anything else than one text (a repeated parameter) counts as absent: the state check refuses it.
const text = z.string().optional().catch(undefined);
const querySchema = z.object({ code: text, state: text, error: text });

/** Back from iNaturalist: the outcome is shown on the service's page. */
export default defineHandler(async event => {
  await requireAdmin(event);
  try {
    await connectInaturalist(await getValidatedQuery(event, querySchema));
    return redirect('/settings/integrations/inaturalist?outcome=connected');
  } catch (failure) {
    const message = errorMessage(failure, translatorFor(event));
    return redirect(`/settings/integrations/inaturalist?outcome=error&message=${encodeURIComponent(message)}`);
  }
});
