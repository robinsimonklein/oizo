// Resets the password of an account when it is lost, with no running application needed:
//
//   node scripts/reset-password.mjs [username]
//
// Without a username, the oldest administrator is chosen. The database is `NUXT_DB_FILE_NAME` (`./.data/db.sqlite` by
// default); in the Docker image it is set to `/data/db.sqlite`, so:
//
//   docker compose exec oizo node scripts/reset-password.mjs
//
// A random password is generated and printed once, and the account's sessions are closed. The hash is the one
// better-auth writes (scrypt, same parameters): `test/unit/reset-password.test.ts` checks that better-auth accepts it.
// No dependency: it runs as is in the image, which only holds the built application.
import { randomBytes, scrypt } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';

const SCRYPT = { N: 16384, r: 16, p: 1, dkLen: 64 };

/** better-auth's password hash: `salt:key`, both in hexadecimal. */
export const hashPassword = password =>
  new Promise((resolve, reject) => {
    const salt = randomBytes(16).toString('hex');
    scrypt(
      password.normalize('NFKC'),
      salt,
      SCRYPT.dkLen,
      { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p, maxmem: 128 * SCRYPT.N * SCRYPT.r * 2 },
      (error, key) => (error ? reject(error) : resolve(`${salt}:${key.toString('hex')}`)),
    );
  });

/** 20 characters from an alphabet without look-alikes (no 0/O, 1/l/I). */
export const generatePassword = () => {
  const alphabet = 'abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from(randomBytes(20), byte => alphabet[byte % alphabet.length]).join('');
};

/**
 * Sets a new password on the account `username`, or on the oldest administrator. Returns the account's username and
 * the password, or throws if there is no such account.
 */
export const resetPassword = async (file, username, password = generatePassword()) => {
  const db = new DatabaseSync(file);
  try {
    const user = username
      ? db.prepare('select id, username from user where username = ?').get(username)
      : db.prepare("select id, username from user where role = 'admin' order by created_at limit 1").get();
    if (!user) throw new Error(username ? `No account named "${username}".` : 'No administrator account.');

    const hash = await hashPassword(password);
    const now = Date.now();
    const updated = db
      .prepare("update account set password = ?, updated_at = ? where user_id = ? and provider_id = 'credential'")
      .run(hash, now, user.id);
    if (!updated.changes) throw new Error(`The account "${user.username}" has no password to reset.`);
    // Whoever was signed in with the old password is signed out.
    db.prepare('delete from session where user_id = ?').run(user.id);
    return { username: user.username, password };
  } finally {
    db.close();
  }
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const file = process.env.NUXT_DB_FILE_NAME || './.data/db.sqlite';
  try {
    const { username, password } = await resetPassword(file, process.argv[2]);
    // eslint-disable-next-line no-console -- the command's output
    console.log(`New password for "${username}": ${password}`);
    // eslint-disable-next-line no-console -- the command's output
    console.log('Change it in Settings > Change my password after signing in.');
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
