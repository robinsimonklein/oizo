import { defineHandler, readValidatedBody } from 'nitro/h3';
import { accountSchemas, ADMIN_ROLE, placeholderEmail } from '../../shared/utils/account';

// A single Node server: this lock is enough to keep two simultaneous requests from each creating an administrator.
let creating = false;

/** First launch: creates the administrator account. Refused as soon as an account exists. */
export default defineHandler(async event => {
  // Once configured, refused without reading the body.
  if (!(await isSetupNeeded())) throw httpError(event, 403, 'errors.alreadyConfigured');
  const { username, password } = await readValidatedBody(event, accountSchemas(translatorFor(event)).credentialsSchema);

  if (creating) throw httpError(event, 409, 'errors.setupInProgress');
  creating = true;
  try {
    if (!(await isSetupNeeded())) throw httpError(event, 403, 'errors.alreadyConfigured');

    // Without request headers, the `admin` plugin's server call does not require a session.
    await useAuth().api.createUser({
      body: { email: placeholderEmail(), name: username, password, role: ADMIN_ROLE, data: { username } },
    });
  } finally {
    creating = false;
  }

  return { ok: true };
});
