import type { AsyncDataRequestStatus } from '#app';

type Options = {
  /** The name the answer is kept under, and what it depends on (see `useKept`). */
  kept: KeptOptions & {
    as: string;
    /** Whether an answer is worth keeping; all of them by default. */
    when?: (_answer: never) => boolean;
  };
};

/**
 * What a kept fetch adds: until the server answers, its data is the last answer known rather than its default, and
 * its status stays the server's own. `known` tells whether there is something to show, an answer kept or new: until
 * then a list is unknown rather than empty, and a skeleton stands in for it.
 */
const keep = (options: Options & { default?: () => unknown }) => {
  const { as, when, ...rest } = options.kept;
  const last = useKept<unknown>(as, rest);
  const found = last.value !== undefined;

  const empty = options.default;
  options.default = () => last.value ?? empty?.();

  return ({ data, status }: { data: Ref<unknown>; status: Ref<AsyncDataRequestStatus> }) => {
    const loaded = useLoaded(status);
    watch(status, value => {
      if (value === 'success' && data.value != null && (when?.(data.value as never) ?? true)) last.value = data.value;
    });
    return { known: computed(() => loaded.value || found) };
  };
};

/** `useFetch` and `useAsyncData` in the browser, opening on the last answer known (`kept`). */
export const useKeptFetch = createUseFetch({
  server: false,
  addons: [defineUseFetchAddon<Options, { known: ComputedRef<boolean> }>({ setup: keep })],
});
export const useKeptAsyncData = createUseAsyncData({
  server: false,
  addons: [defineUseAsyncDataAddon<Options, { known: ComputedRef<boolean> }>({ setup: keep })],
});
