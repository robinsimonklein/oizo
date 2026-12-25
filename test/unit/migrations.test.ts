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
        // Their order (and so their `id`) follows how the table was built, which a column added later changes.
        foreignKeys: (db.prepare(`pragma foreign_key_list("${name}")`).all() as { id: number }[])
          .map(({ id: _id, ...key }) => key)
          .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))),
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

  it('ajoutent le retour après absence aux préférences qui gardent la première de la saison', () => {
    const client = new DatabaseSync(':memory:');
    const run = (directory: string) => {
      for (const statement of readFileSync(join(folder, directory, 'migration.sql'), 'utf8').split(
        '--> statement-breakpoint',
      )) {
        client.exec(statement);
      }
    };
    const directories = readdirSync(folder).sort();
    const index = directories.findIndex(directory => directory.endsWith('_back_notification'));
    directories.slice(0, index).forEach(run);
    // Some migrations turn foreign keys back on: the preferences are inserted without their accounts.
    client.exec('PRAGMA foreign_keys = OFF');

    const insert = client.prepare(
      'insert into notification_preference (user_id, types, quiet_start, quiet_end, timezone) values (?, ?, 0, 0, ?)',
    );
    insert.run('seasons', JSON.stringify(['new_species', 'season_first', 'health']), 'UTC');
    insert.run('no-seasons', JSON.stringify(['new_species']), 'UTC');
    insert.run('already', JSON.stringify(['season_first', 'back']), 'UTC');
    run(directories[index]!);

    const types = Object.fromEntries(
      (
        client.prepare('select user_id, types from notification_preference').all() as {
          user_id: string;
          types: string;
        }[]
      ).map(row => [row.user_id, JSON.parse(row.types)]),
    );
    expect(types).toEqual({
      seasons: ['new_species', 'season_first', 'health', 'back'],
      'no-seasons': ['new_species'],
      already: ['season_first', 'back'],
    });
  });

  it('add the evening summary to the saved preferences, but to those that turned everything off', () => {
    const client = new DatabaseSync(':memory:');
    const directories = readdirSync(folder).sort();
    const index = directories.findIndex(directory => directory.endsWith('_notification_onboarding'));
    const run = (directory: string) =>
      readFileSync(join(folder, directory, 'migration.sql'), 'utf8')
        .split('--> statement-breakpoint')
        .forEach(statement => client.exec(statement));
    directories.slice(0, index).forEach(run);
    client.exec('PRAGMA foreign_keys = OFF');
    const insert = client.prepare(
      'insert into notification_preference (user_id, types, quiet_start, quiet_end, timezone) values (?, ?, 0, 0, ?)',
    );
    insert.run('some', JSON.stringify(['rare']), 'UTC');
    insert.run('none', '[]', 'UTC');
    run(directories[index]!);

    const rows = client.prepare('select user_id, types from notification_preference').all();
    expect(Object.fromEntries(rows.map(row => [row.user_id, JSON.parse(String(row.types))]))).toEqual({
      some: ['rare', 'evening_summary'],
      none: [],
    });
  });

  it('add the seeds to the saved preferences, but to those that turned everything off', () => {
    const client = new DatabaseSync(':memory:');
    const directories = readdirSync(folder).sort();
    const index = directories.findIndex(directory => directory.endsWith('_seed_reserve'));
    const run = (directory: string) =>
      readFileSync(join(folder, directory, 'migration.sql'), 'utf8')
        .split('--> statement-breakpoint')
        .forEach(statement => client.exec(statement));
    directories.slice(0, index).forEach(run);
    client.exec('PRAGMA foreign_keys = OFF');
    const insert = client.prepare(
      'insert into notification_preference (user_id, types, quiet_start, quiet_end, timezone) values (?, ?, 0, 0, ?)',
    );
    insert.run('some', JSON.stringify(['rare']), 'UTC');
    insert.run('none', '[]', 'UTC');
    run(directories[index]!);

    const rows = client.prepare('select user_id, types from notification_preference').all();
    expect(Object.fromEntries(rows.map(row => [row.user_id, JSON.parse(String(row.types))]))).toEqual({
      some: ['rare', 'seeds'],
      none: [],
    });
  });

  it('give the favorites of the household to every account', () => {
    const client = new DatabaseSync(':memory:');
    const directories = readdirSync(folder).sort();
    const index = directories.findIndex(directory => directory.endsWith('_favorites_per_account'));
    const run = (directory: string) =>
      readFileSync(join(folder, directory, 'migration.sql'), 'utf8')
        .split('--> statement-breakpoint')
        .forEach(statement => client.exec(statement));
    directories.slice(0, index).forEach(run);
    client.exec(`
      insert into user (id, name, email, email_verified, created_at, updated_at)
        values ('robin', 'robin', 'r', 0, 0, 0), ('lea', 'lea', 'l', 0, 0, 0);
      insert into site (id, name, type, created_at) values (1, 'Garden', 'feeder', 0);
      insert into visit (id, site_id, started_at, favorite_at) values (1, 1, 10, 500), (2, 1, 20, null);
    `);
    run(directories[index]!);

    expect(
      client
        .prepare('select user_id, visit_id, created_at from favorite order by user_id')
        .all()
        .map(row => ({ ...row })),
    ).toEqual([
      { user_id: 'lea', visit_id: 1, created_at: 500 },
      { user_id: 'robin', visit_id: 1, created_at: 500 },
    ]);
    // The visits stay.
    expect(client.prepare('select count(*) as count from visit').get()).toEqual({ count: 2 });
  });
});
