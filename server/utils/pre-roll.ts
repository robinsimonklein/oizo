import { fetchPreCaptures } from './frigate';
import { getSettings } from './settings';

/**
 * Frigate's own default `pre_capture`, in seconds: what it keeps before a detection unless told otherwise. Used only
 * while its configuration has never been read.
 */
export const FRIGATE_PRE_CAPTURE = 5;

/** How long the cameras' `pre_capture` read from Frigate is trusted, and how long a visit's page waits for it. */
const KEPT = 5 * 60_000;
const TIMEOUT = 3000;
/** After Frigate did not answer, how long before it is asked again: a page does not wait for it each time. */
const RETRY = 60_000;

let known: { url: string; values: Map<string, number> } | undefined;
let asked: string | undefined;
let askAfter = 0;
let pending: Promise<void> | undefined;

/**
 * How many seconds before a visit's start its video starts, for a video cut now: what Frigate keeps before each
 * detection of the camera (`pre_capture`), so that the bird's arrival is in it without asking for what Frigate may have
 * dropped. Read in Frigate's configuration, a few minutes at a time; when Frigate does not answer, the last value read,
 * or Frigate's default.
 */
export const currentPreRoll = async (camera: string, frigateUrl = getSettings().frigateUrl) => {
  if (!frigateUrl) return FRIGATE_PRE_CAPTURE;

  if (asked !== frigateUrl || Date.now() >= askAfter) {
    asked = frigateUrl;
    pending ??= fetchPreCaptures(frigateUrl, TIMEOUT)
      .then(values => {
        known = { url: frigateUrl, values };
        askAfter = Date.now() + KEPT;
      })
      // What was read stays.
      .catch(() => {
        askAfter = Date.now() + RETRY;
      })
      .finally(() => {
        pending = undefined;
      });
    await pending;
  }
  return (known?.url === frigateUrl ? known.values.get(camera) : undefined) ?? FRIGATE_PRE_CAPTURE;
};

/** Forgets what was read, for the tests. */
export const resetPreRolls = () => {
  known = undefined;
  asked = undefined;
  askAfter = 0;
};
