import { existsSync } from 'node:fs';

/**
 * Files made the first time they are asked for, then kept (a download from an outside service, most often): one making
 * at a time per `key`, and one that failed is not tried again before `retryAfter` milliseconds. `warn` is told what
 * failed.
 */
export const keptFiles = (retryAfter: number, warn: (_message: string) => void) => {
  const pending = new Map<string, Promise<void>>();
  const failedAt = new Map<string, number>();

  /** Whether the making of `key` failed lately: it is not tried again yet. */
  const givenUp = (key: string) => Date.now() - (failedAt.get(key) ?? -Infinity) < retryAfter;

  /**
   * Whether the file at `path` is there, once made by `make` when it was not. False when it cannot be had for now;
   * `name` says which one in the warning.
   */
  const ensure = async (key: string, path: string, make: () => Promise<void>, name = key) => {
    if (existsSync(path)) return true;
    if (givenUp(key)) return false;
    let task = pending.get(key);
    if (!task) {
      task = make().finally(() => pending.delete(key));
      pending.set(key, task);
    }
    try {
      await task;
      return true;
    } catch (error) {
      failedAt.set(key, Date.now());
      warn(`${name}: ${(error as Error).message}`);
      return false;
    }
  };

  return { ensure, givenUp };
};
