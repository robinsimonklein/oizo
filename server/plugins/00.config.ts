import { consola } from 'consola';
import { definePlugin } from 'nitro';
import { APP_SECRET_MIN_LENGTH, appSecret } from '../utils/secrets';

/** What prevents a correct start. Exported for tests. */
export const configProblems = () =>
  appSecret()
    ? []
    : [
        `OIZO_APP_SECRET is required (at least ${APP_SECRET_MIN_LENGTH} characters): set it to the output of \`openssl rand -base64 32\`, and keep it.`,
      ];

// Before anything else: a server without its root secret does not start.
export default definePlugin(() => {
  if (import.meta.prerender) return;
  const problems = configProblems();
  if (!problems.length) return;
  for (const problem of problems) consola.withTag('config').error(problem);
  process.exit(1);
});
