import { createAuthClient } from 'better-auth/vue';
import { adminClient, inferAdditionalFields, usernameClient } from 'better-auth/client/plugins';

// better-auth client for actions (sign-in, sign-out…). To read the session, go through `useUserSession()`.
export const authClient = createAuthClient({
  // `locale`: the additional field declared in `server/utils/auth.ts`.
  plugins: [
    usernameClient(),
    adminClient(),
    inferAdditionalFields({ user: { locale: { type: 'string', required: false } } }),
  ],
});

export type AuthSession = typeof authClient.$Infer.Session;
