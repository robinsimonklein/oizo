import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { drizzle } from 'drizzle-orm/node-sqlite';
import { useRuntimeConfig } from 'nitro/runtime-config';
import { relations } from '../database/relations';

let db: ReturnType<typeof createDb> | undefined;

const createDb = () => {
  const { dbFileName } = useRuntimeConfig();

  // `node:sqlite` creates the missing SQLite file but not its parent folder
  // (`.data/` is not versioned and may not exist on first start).
  mkdirSync(dirname(dbFileName), { recursive: true });

  const client = new DatabaseSync(dbFileName);
  // WAL: reads are not blocked by a write. The mode is saved in the file.
  client.exec('PRAGMA journal_mode = WAL');

  return drizzle({ client, relations });
};

export const useDrizzle = () => (db ??= createDb());
