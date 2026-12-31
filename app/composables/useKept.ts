import type { AsyncDataRequestStatus } from '#app';

/** What the device keeps of the main tabs, one answer per name: read before the server has answered. */
const PREFIX = 'oizo:kept:';
/** The details opened since the application started, by name: in memory only, the latest ones. */
const opened = new Map<string, string>();
const MOST_OPENED = 40;

/** An answer, and whose and what it is the answer to: it is never shown for anything else. */
type Kept = { for: string; at: number; value: unknown };

/** Forgets every answer kept on this device: signed out, nothing of the garden stays behind. */
export const forgetKept = () => {
  opened.clear();
  try {
    for (const key of Object.keys(localStorage)) if (key.startsWith(PREFIX)) localStorage.removeItem(key);
  } catch {
    // No storage in this browser: nothing was kept there.
  }
};

/**
 * The last answer known under a name, to show while the server is asked again. It only stands for the same account,
 * the same language and the same build (a new version may shape its answers otherwise), and the same `params`.
 */
export const useKeptAnswer = <T>(name: string, { session = false } = {}) => {
  const { user } = useUserSession();
  const { locale } = useNuxtApp().$i18n;
  const { buildId } = useRuntimeConfig().app;
  const key = PREFIX + name;
  const owner = (params: unknown) => JSON.stringify([buildId, user.value?.id, locale.value, params]);

  const read = (params: unknown, maxAge = Infinity): T | undefined => {
    if (import.meta.server || !user.value) return undefined;
    try {
      const text = session ? opened.get(key) : localStorage.getItem(key);
      if (!text) return undefined;
      const kept = JSON.parse(text) as Kept;
      return kept.for === owner(params) && Date.now() - kept.at < maxAge ? (kept.value as T) : undefined;
    } catch {
      return undefined;
    }
  };

  const write = (params: unknown, value: T) => {
    // Nothing is kept once signed out: an answer may still arrive then.
    if (import.meta.server || !user.value) return;
    const text = JSON.stringify({ for: owner(params), at: Date.now(), value } satisfies Kept);
    if (session) {
      opened.delete(key);
      opened.set(key, text);
      if (opened.size > MOST_OPENED) opened.delete(opened.keys().next().value!);
      return;
    }
    try {
      localStorage.setItem(key, text);
    } catch {
      // Full, or refused: the older answer would be wrong, the page simply waits for the server next time.
      localStorage.removeItem(key);
    }
  };

  return { read, write };
};

/**
 * Shows the last answer known of a fetch until the server gives the new one, which replaces it. To call right after
 * the fetch, whose `data` and `status` it takes: the status stays the server's own.
 *
 * Returns whether there is something to show: an answer, kept or new. Until then its list is unknown rather than
 * empty, and a skeleton stands in for it.
 */
export const useKept = <T>(
  name: string,
  { data, status }: { data: Ref<T>; status: Ref<AsyncDataRequestStatus> },
  {
    params = () => [],
    session,
    maxAge,
  }: {
    /** What the answer depends on (site, period…); null when it is not to be kept. */
    params?: () => unknown[] | null;
    /** Kept until the application closes, not on the device: the details, of which there are too many. */
    session?: boolean;
    /** Not shown past this age, in milliseconds. */
    maxAge?: number;
  } = {},
) => {
  const loaded = useLoaded(status);
  const { read, write } = useKeptAnswer<T>(name, { session });

  const asked = params();
  const kept = asked && !loaded.value ? read(asked, maxAge) : undefined;
  if (kept !== undefined) data.value = kept;

  watch(status, value => {
    const answered = value === 'success' ? params() : null;
    if (answered && data.value != null) write(answered, toRaw(data.value));
  });

  return computed(() => loaded.value || kept !== undefined);
};
