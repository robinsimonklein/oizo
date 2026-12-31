import { StorageSerializers } from '@vueuse/core';

/** What starts the name of everything kept, in the browser's storage as in the application's state. */
const PREFIX = 'oizo:kept:';

/** A value, and whose and what it is the answer to: it is never shown for anything else. */
type Kept = { for: string; at: number; value: unknown };

export type KeptOptions = {
  /** What the value depends on (site, period…); null when it is not to be kept. */
  by?: () => unknown[] | null;
  /** Kept until the application closes, not on the device: the details, of which there are too many. */
  session?: boolean;
  /** Not read past this age, in milliseconds. */
  maxAge?: number;
};

/**
 * The last value known under a name, undefined without one. It only stands for the same account, the same language and
 * the same build (a new version may shape its answers otherwise), and for what it depends on (`by`).
 */
export const useKept = <T>(name: string, { by = () => [], session, maxAge = Infinity }: KeptOptions = {}) => {
  const { user } = useUserSession();
  const { locale } = useNuxtApp().$i18n;
  const { buildId } = useRuntimeConfig().app;

  const kept = session
    ? useState<Kept | null>(PREFIX + name, () => null)
    : useLocalStorage<Kept | null>(PREFIX + name, null, {
        serializer: StorageSerializers.object,
        shallow: true,
        // Written at once: signing out must not be followed by a write still waiting.
        flush: 'sync',
        listenToStorageChanges: false,
        // A full or refused storage: the page simply waits for the server next time.
        onError: () => {},
      });

  /** Nothing is kept once signed out: an answer may still arrive then. */
  const owner = () => {
    const depends = by();
    return user.value && depends ? JSON.stringify([buildId, user.value.id, locale.value, depends]) : null;
  };

  return computed<T | undefined>({
    get: () =>
      kept.value && kept.value.for === owner() && Date.now() - kept.value.at < maxAge
        ? (kept.value.value as T)
        : undefined,
    set: value => {
      const given = owner();
      if (given && import.meta.client) kept.value = { for: given, at: Date.now(), value: toRaw(value) };
    },
  });
};

/** Forgets everything kept: signed out, nothing of the garden stays on the device. */
export const forgetKept = () => {
  clearNuxtState(key => key.startsWith(PREFIX));
  for (const key of Object.keys(localStorage)) if (key.startsWith(PREFIX)) localStorage.removeItem(key);
};
