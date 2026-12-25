import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { passkey } from '@better-auth/passkey';
import { admin, username } from 'better-auth/plugins';
import { useRuntimeConfig } from 'nitro/runtime-config';
import { z } from 'zod';
import { ADMIN_ROLE, DEFAULT_ROLE, PASSWORD_MIN_LENGTH } from '../../shared/utils/account';
import { LOCALES } from '../../shared/utils/locale';
import { roleAccess } from '../../shared/utils/role-access';
import * as schema from '../database/schema';
import { useDrizzle } from './drizzle';
import { devTrustedOrigins, passkeyHost } from './passkeys';
import { authSecret } from './secrets';

let auth: ReturnType<typeof createAuth> | undefined;

const createAuth = () => {
  const { authUrl } = useRuntimeConfig();

  return betterAuth({
    appName: 'Oizo',
    // Without `OIZO_AUTH_URL`, the URL (and the only accepted origin) is that of each request: the app is
    // self-hosted, its address (local IP, Tailscale, domain behind a proxy) is not known in advance.
    // Do not replace it with `allowedHosts: ['*']`, which would accept every origin (CSRF).
    baseURL: authUrl ? String(authUrl) : undefined,
    // Derived from `OIZO_APP_SECRET` (see `secrets.ts`).
    secret: authSecret(),
    // In dev only, `https://localhost` next to `http://localhost` (`pnpm dev --https`): see `devTrustedOrigins()`.
    trustedOrigins: import.meta.dev ? devTrustedOrigins(String(authUrl ?? '')) : undefined,
    database: drizzleAdapter(useDrizzle(), {
      provider: 'sqlite',
      // The adapter looks tables up by better-auth model name, not by export name.
      schema: {
        user: schema.userTable,
        session: schema.sessionTable,
        account: schema.accountTable,
        verification: schema.verificationTable,
        passkey: schema.passkeyTable,
      },
    }),
    // No open sign-up: the first account comes from `/api/setup`, the following ones from an
    // administrator's invitation (`account-link.ts`).
    emailAndPassword: { enabled: true, disableSignUp: true, minPasswordLength: PASSWORD_MIN_LENGTH },
    disabledPaths: [
      // Sign-in is by username only.
      '/sign-in/email',
      '/is-username-available',
      // Roles change through `/api/users/[id]/role`, which always keeps an administrator.
      '/admin/set-role',
      '/admin/update-user',
    ],
    session: { expiresIn: 60 * 60 * 24 * 90, updateAge: 60 * 60 * 24 },
    user: {
      additionalFields: {
        // The account's language, which an account sets for itself (`authClient.updateUser`).
        locale: { type: 'string', required: false, input: true, validator: { input: z.enum(LOCALES) } },
        // Set by `/api/onboarding` only.
        onboardedAt: { type: 'date', required: false, input: false },
      },
    },
    plugins: [
      username(),
      admin({ defaultRole: DEFAULT_ROLE, adminRoles: [ADMIN_ROLE], ...roleAccess }),
      // An account adds its passkeys once signed in; the password stays. See `passkeyHost()` for where they work.
      passkey({ rpID: passkeyHost(String(authUrl ?? '')) }),
    ],
    // Sign-in attempt limit, outside dev.
    rateLimit: { enabled: !import.meta.dev },
    advanced: {
      cookiePrefix: 'oizo',
      trustedProxyHeaders: true,
      // A `Secure` cookie would prevent signing in over http on the local network: only with an https URL.
      useSecureCookies: String(authUrl).startsWith('https://'),
    },
  });
};

export const useAuth = () => (auth ??= createAuth());
