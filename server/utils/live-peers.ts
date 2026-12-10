/** Simultaneous live views allowed per account, and in total: each one holds its own go2rtc connection. */
export const MAX_LIVE_PER_USER = 4;
export const MAX_LIVE_TOTAL = 16;
/** Above this much video queued for a browser that does not read, its connection is closed. */
export const MAX_LIVE_BUFFERED = 8 * 1024 * 1024;
/** Messages kept from the browser while go2rtc is not connected yet. */
export const MAX_LIVE_PENDING = 4;
/** How often an open live view checks that its session still exists. */
export const LIVE_SESSION_CHECK_MS = 30_000;

const open = new Map<string, number>();

/** Reserves a live view for `userId`: false when the account or the instance has too many open. */
export const reserveLive = (userId: string) => {
  let total = 0;
  for (const count of open.values()) total += count;
  const mine = open.get(userId) ?? 0;
  if (mine >= MAX_LIVE_PER_USER || total >= MAX_LIVE_TOTAL) return false;
  open.set(userId, mine + 1);
  return true;
};

/** Releases a live view reserved with `reserveLive`. */
export const releaseLive = (userId: string) => {
  const mine = (open.get(userId) ?? 0) - 1;
  if (mine > 0) open.set(userId, mine);
  else open.delete(userId);
};

/** The only message a browser may send to go2rtc: the codecs it supports (`{"type":"mse","value":"…"}`). */
export const isLiveRequest = (text: string) => {
  if (text.length > 1024) return false;
  try {
    const message = JSON.parse(text) as unknown;
    return (
      typeof message === 'object' &&
      message !== null &&
      (message as { type?: unknown }).type === 'mse' &&
      typeof (message as { value?: unknown }).value === 'string'
    );
  } catch {
    return false;
  }
};
