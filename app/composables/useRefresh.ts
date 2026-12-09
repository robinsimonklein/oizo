/** Calls `refresh` at regular intervals while the component is displayed. */
export const useRefresh = (refresh: () => unknown, delay: number) => {
  useIntervalFn(refresh, delay);
};
