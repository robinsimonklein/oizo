/** Published versions of the application: `vX.Y.Z` tags on GitHub. */
export const RELEASES_URL = 'https://github.com/robinsimonklein/oizo/releases';

/** A version newer than the one that runs, if there is one, for the administrators. */
export type ReleaseState = { newer: { version: string; url: string } | null };

const VERSION = /^v?(\d+)\.(\d+)\.(\d+)$/;

/** Whether a version comes after another one. A version of another form (a pre-release) is never compared. */
export const isNewerVersion = (version: string, than: string) => {
  const [a, b] = [VERSION.exec(version), VERSION.exec(than)];
  if (!a || !b) return false;
  const part = [1, 2, 3].find(index => a[index] !== b[index]);
  return part !== undefined && Number(a[part]) > Number(b[part]);
};
