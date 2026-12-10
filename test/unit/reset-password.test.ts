import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { verifyPassword } from 'better-auth/crypto';
import { useRuntimeConfig } from 'nitro/runtime-config';
import { beforeEach, describe, expect, it } from 'vitest';
import { emptyDatabase } from '../helpers';
// @ts-expect-error: a script with no type declarations.
import { generatePassword, hashPassword, resetPassword } from '../../scripts/reset-password.mjs';

const file = () => useRuntimeConfig().dbFileName as string;

const insert = (id: string, role: string | null, createdAt: number, password = 'old') => {
  const db = new DatabaseSync(file());
  db.prepare(
    'insert into user (id, name, email, email_verified, username, role, created_at, updated_at) values (?, ?, ?, 0, ?, ?, ?, ?)',
  ).run(id, id, `${id}@oizo.test`, id, role, createdAt, createdAt);
  db.prepare(
    "insert into account (id, user_id, account_id, provider_id, password, created_at, updated_at) values (?, ?, ?, 'credential', ?, ?, ?)",
  ).run(`account-${id}`, id, id, password, createdAt, createdAt);
  db.prepare(
    'insert into session (id, user_id, token, expires_at, created_at, updated_at) values (?, ?, ?, ?, ?, ?)',
  ).run(`session-${id}`, id, `token-${id}`, createdAt + 1e9, createdAt, createdAt);
  db.close();
};

const read = (sql: string, ...params: string[]) => {
  const db = new DatabaseSync(file());
  const rows = db.prepare(sql).all(...params) as Record<string, unknown>[];
  db.close();
  return rows;
};

beforeEach(() => emptyDatabase());

describe('réinitialisation du mot de passe', () => {
  it('écrit un hachage que better-auth accepte, et ferme les sessions', async () => {
    insert('alice', 'admin', 1000);

    const { username, password } = await resetPassword(file(), 'alice');

    expect(username).toBe('alice');
    expect(password).toHaveLength(20);
    const [{ password: hash }] = read("select password from account where user_id = 'alice'") as { password: string }[];
    expect(await verifyPassword({ hash, password })).toBe(true);
    expect(await verifyPassword({ hash, password: 'wrong' })).toBe(false);
    expect(read("select id from session where user_id = 'alice'")).toEqual([]);
  });

  it('produit le même hachage que better-auth, au format près', async () => {
    const hash: string = await hashPassword('Mot de passe é');
    expect(hash).toMatch(/^[0-9a-f]{32}:[0-9a-f]{128}$/);
    expect(await verifyPassword({ hash, password: 'Mot de passe é' })).toBe(true);
    expect(generatePassword()).not.toBe(generatePassword());
  });

  it('prend l’administrateur le plus ancien par défaut, sans toucher aux autres', async () => {
    insert('member', null, 500);
    insert('second', 'admin', 2000);
    insert('first', 'admin', 1000);

    expect((await resetPassword(file())).username).toBe('first');
    const hashes = Object.fromEntries(
      (read('select user_id, password from account') as { user_id: string; password: string }[]).map(row => [
        row.user_id,
        row.password,
      ]),
    );
    expect(hashes.member).toBe('old');
    expect(hashes.second).toBe('old');
    expect(hashes.first).not.toBe('old');
    expect(read("select id from session where user_id = 'second'")).toHaveLength(1);
  });

  it('refuse un compte absent', async () => {
    await expect(resetPassword(file(), 'nobody')).rejects.toThrow('No account named "nobody"');
    await expect(resetPassword(file())).rejects.toThrow('No administrator account');
  });

  it('s’exécute en ligne de commande, sans dépendance', () => {
    insert('alice', 'admin', 1000);
    const output = execFileSync('node', [join(process.cwd(), 'scripts/reset-password.mjs'), 'alice'], {
      env: { ...process.env, OIZO_DB_FILE_NAME: file() },
      encoding: 'utf8',
    });
    expect(output).toMatch(/New password for "alice": \S{20}\n/);
  });
});
