import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { prefixStorage } from 'unstorage';
import { afterAll, inject, vi } from 'vitest';

// Each test file has its own database.
const config = vi.hoisted(() => ({
  dbFileName: '',
  frigateUrl: 'http://frigate.test:5000',
  modelPath: '',
  appSecret: 'oizo-test-app-secret-of-32-characters',
}));
vi.mock('nitro/runtime-config', () => ({ useRuntimeConfig: () => config }));
// Nitro's cache, in memory: the plugin that mounts it on disk does not run in tests.
vi.mock('nitro/storage', async () => {
  const { createStorage } = await import('unstorage');
  const storage = createStorage();
  return { useStorage: (base = '') => (base ? prefixStorage(storage, base) : storage) };
});

const directory = mkdtempSync(join(tmpdir(), 'oizo-test-'));
config.dbFileName = join(directory, 'db.sqlite');

const client = new DatabaseSync(config.dbFileName);
client.exec(inject('schemaSql'));
client.close();

afterAll(() => rmSync(directory, { recursive: true, force: true }));
