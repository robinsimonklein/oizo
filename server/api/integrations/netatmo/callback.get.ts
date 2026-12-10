import { defineHandler, getQuery, redirect } from 'nitro/h3';
import { connectNetatmo } from '../../../utils/integrations/netatmo';

/** Back from Netatmo: the outcome is shown on the Integrations page. */
export default defineHandler(async event => {
  await requireAdmin(event);
  const { code, state, error } = getQuery(event);
  const text = (value: unknown) => (typeof value === 'string' ? value : undefined);
  try {
    await connectNetatmo({ code: text(code), state: text(state), error: text(error) });
    return redirect('/settings/integrations?netatmo=connected');
  } catch (failure) {
    const message = errorMessage(failure, translatorFor(event));
    return redirect(`/settings/integrations?netatmo=error&message=${encodeURIComponent(message)}`);
  }
});
