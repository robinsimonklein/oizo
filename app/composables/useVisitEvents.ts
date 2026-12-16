// The tab's events stream (`/api/events`): one connection, shared by every component that follows the visits.

/** Without any event, what is displayed is still fetched again this often: a stream can stay silent for a reason. */
const SAFETY_MS = 5 * 60_000;
/** The browser reconnects by itself after a cut, not after a refusal (a proxy answering while the server restarts). */
const RETRY_MS = 15_000;

// eslint-disable-next-line no-unused-vars
type Listener = (event?: VisitsEvent) => unknown;

const listeners = new Set<Listener>();
let source: EventSource | undefined;
let retry: ReturnType<typeof setTimeout> | undefined;
let wanted = false;
// Events may have been missed while the stream was down: once it is back, everything is fetched again.
let lost = false;

const notify = (event?: VisitsEvent) => listeners.forEach(listener => listener(event));

const connect = () => {
  source = new EventSource('/api/events');
  source.onopen = () => {
    if (lost) notify();
    lost = false;
  };
  source.onmessage = ({ data }) => {
    try {
      const event = visitsEventSchema.safeParse(JSON.parse(data));
      if (event.success) notify(event.data);
    } catch {
      // Not an event of ours.
    }
  };
  source.onerror = () => {
    lost = true;
    if (source?.readyState !== EventSource.CLOSED) return;
    source = undefined;
    if (wanted) retry = setTimeout(connect, RETRY_MS);
  };
};

/** Opens the stream, for a signed-in account. */
export const openEvents = () => {
  if (wanted) return;
  wanted = true;
  connect();
};

export const closeEvents = () => {
  wanted = false;
  lost = false;
  clearTimeout(retry);
  source?.close();
  source = undefined;
};

/**
 * Calls `refresh` when visits changed, while the component is displayed: with the event, or without one when anything
 * may have changed (stream back after a cut, page shown again, safety interval). A hidden page waits to be shown.
 */
export const useVisitEvents = (refresh: Listener) => {
  const visibility = useDocumentVisibility();
  let missed = false;

  const listener: Listener = event => {
    if (visibility.value === 'hidden') missed = true;
    else refresh(event);
  };
  onMounted(() => listeners.add(listener));
  onUnmounted(() => listeners.delete(listener));

  watch(visibility, value => {
    if (value !== 'visible' || !missed) return;
    missed = false;
    refresh();
  });
  useIntervalFn(() => listener(), SAFETY_MS);
};
