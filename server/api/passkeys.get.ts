import { defineHandler } from 'nitro/h3';
import { useRuntimeConfig } from 'nitro/runtime-config';

/** Where passkeys work, which the sign-in page needs before any session. */
export default defineHandler(() => ({ host: passkeyHost(String(useRuntimeConfig().authUrl ?? '')) }));
