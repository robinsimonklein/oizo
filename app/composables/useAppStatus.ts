/**
 * What the server says of itself (administrators): Frigate, the broker, the model, what is kept. One request for every
 * component that reads it; `immediate: false` leaves it to whoever needs it first.
 */
export const useAppStatus = (immediate = true) =>
  useFetch<AppStatus>('/api/status', { key: 'status', server: false, immediate });
