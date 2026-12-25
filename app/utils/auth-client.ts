import { passkeyClient } from '@better-auth/passkey/client';
import { createAuthClient } from 'better-auth/vue';
import { adminClient, inferAdditionalFields, usernameClient } from 'better-auth/client/plugins';

// better-auth client for actions (sign-in, sign-out…). To read the session, go through `useUserSession()`.
export const authClient = createAuthClient({
  // `locale`, `onboardedAt`: the additional fields declared in `server/utils/auth.ts`.
  plugins: [
    usernameClient(),
    adminClient(roleAccess),
    passkeyClient(),
    inferAdditionalFields({
      user: {
        locale: { type: 'string', required: false },
        onboardedAt: { type: 'date', required: false, input: false },
      },
    }),
  ],
});

export type AuthSession = typeof authClient.$Infer.Session;
