import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, inject, it } from 'vitest';
import { join } from 'node:path';
import { drizzle } from 'drizzle-orm/node-sqlite';
import { migrate } from 'drizzle-orm/node-sqlite/migrator';

const folder = join(process.cwd(), 'server/database/migrations');

/** What a database looks like: tables, columns (type, nullability, default, key), indexes and foreign keys. */
const describeSchema = (db: DatabaseSync) => {
  const names = (
    db
      .prepare("select name from sqlite_master where type = 'table' and name not like 'sqlite_%' order by name")
      .all() as { name: string }[]
  )
    .map(({ name }) => name)
    .filter(name => name !== '__drizzle_migrations');
  return Object.fromEntries(
    names.map(name => [
      name,
      {
        columns: db.prepare(`pragma table_info("${name}")`).all(),
        foreignKeys: db.prepare(`pragma foreign_key_list("${name}")`).all(),
        indexes: (db.prepare(`pragma index_list("${name}")`).all() as { name: string; unique: number }[])
          .map(index => ({
            unique: index.unique,
            columns: db.prepare(`pragma index_info("${index.name}")`).all(),
          }))
          .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))),
      },
    ]),
  );
};

describe('migrations', () => {
  it('construisent, sur une base vide, le schéma de schema.ts', () => {
    const migrated = new DatabaseSync(':memory:');
    const directories = readdirSync(folder).sort();
    expect(directories.length).toBeGreaterThan(0);
    for (const directory of directories) {
      for (const statement of readFileSync(join(folder, directory, 'migration.sql'), 'utf8').split(
        '--> statement-breakpoint',
      )) {
        migrated.exec(statement);
      }
    }

    const expected = new DatabaseSync(':memory:');
    expected.exec(inject('schemaSql'));

    expect(describeSchema(migrated)).toEqual(describeSchema(expected));
  });

  it('s’appliquent avec le migrateur de Drizzle, une seule fois', () => {
    const client = new DatabaseSync(':memory:');
    const db = drizzle({ client });

    migrate(db, { migrationsFolder: folder });
    migrate(db, { migrationsFolder: folder });

    const journal = client.prepare('select name from __drizzle_migrations').all() as { name: string }[];
    expect(journal.map(({ name }) => name)).toEqual(readdirSync(folder).sort());
    const expected = new DatabaseSync(':memory:');
    expected.exec(inject('schemaSql'));
    expect(describeSchema(client)).toEqual(describeSchema(expected));
  });
});
