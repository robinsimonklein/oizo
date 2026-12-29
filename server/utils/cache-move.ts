import { cpSync, existsSync, mkdirSync, readdirSync, renameSync, rmdirSync, rmSync } from 'node:fs';
import { join, relative } from 'node:path';
import { cacheDir, dataDir } from './dirs';

/**
 * Brings the cache left in the data volume to the cache folder, once that one is somewhere else: the models are then
 * found without downloading them again, and the old cache no longer weighs on the backups. Folder by folder, copied
 * then deleted as the two may be on different volumes, so that an interrupted move goes on at the next start. What the
 * new folder already has is left alone, in both. Returns the folders moved.
 */
export const moveOldCache = () => {
  const old = join(dataDir(), 'cache');
  // Neither the same folder nor one inside it.
  if (!existsSync(old) || !relative(old, cacheDir()).startsWith('..')) return [];

  const moved: string[] = [];
  for (const name of readdirSync(old)) {
    const target = join(cacheDir(), name);
    if (existsSync(target)) continue;
    const partial = `${target}.moving`;
    rmSync(partial, { recursive: true, force: true });
    mkdirSync(cacheDir(), { recursive: true });
    cpSync(join(old, name), partial, { recursive: true });
    renameSync(partial, target);
    rmSync(join(old, name), { recursive: true, force: true });
    moved.push(name);
  }
  if (!readdirSync(old).length) rmdirSync(old);
  return moved;
};
