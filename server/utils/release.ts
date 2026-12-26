import { consola } from 'consola';
import { z } from 'zod';
import { isNewerVersion, RELEASES_URL, type ReleaseState } from '../../shared/utils/release';

// The latest published release, neither a draft nor a pre-release. Nothing about this instance is sent, not even its
// version: the comparison is made here.
const LATEST_URL = 'https://api.github.com/repos/robinsimonklein/oizo/releases/latest';
const USER_AGENT = 'oizo/1.0 (self-hosted bird feeder application)';
const CHECK_EVERY = 6 * 60 * 60 * 1000;
/** After a failure (no internet, GitHub down): what was known is kept until then. */
const RETRY_AFTER = 60 * 60 * 1000;

const answerSchema = z.object({ tag_name: z.string().regex(/^v\d+\.\d+\.\d+$/) });

let latest: string | null = null;
let nextCheck = 0;
let checking: Promise<void> | undefined;

const check = async () => {
  try {
    const response = await fetch(LATEST_URL, {
      headers: { accept: 'application/vnd.github+json', 'user-agent': USER_AGENT },
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error(`GitHub answered ${response.status}`);
    latest = answerSchema.parse(await response.json()).tag_name.slice(1);
    nextCheck = Date.now() + CHECK_EVERY;
  } catch (error) {
    nextCheck = Date.now() + RETRY_AFTER;
    consola.debug('Latest release unknown:', error);
  }
};

/** The latest release when it is newer than the version that runs. GitHub is asked again every few hours at most. */
export const releaseState = async (current: string): Promise<ReleaseState> => {
  if (Date.now() >= nextCheck) await (checking ??= check().finally(() => (checking = undefined)));
  if (!latest || !isNewerVersion(latest, current)) return { newer: null };
  return { newer: { version: latest, url: `${RELEASES_URL}/tag/v${latest}` } };
};

/** For the tests. */
export const forgetRelease = () => {
  latest = null;
  nextCheck = 0;
};
