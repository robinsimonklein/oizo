import { createServer } from 'node:net';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Aedes } from 'aedes';
import models from '../../../server/database/models.json' with { type: 'json' };
import { BROKER_PORT, DATA_ROOT, dataDir, FRIGATE_PORT, STUB_SPECIES } from './env';
import { startFakeFrigate } from './fake-frigate';
import { stubModel } from './stub-model';

const BROWSERS = ['chromium', 'webkit'];

/**
 * Before the tests: an empty data folder per browser, with two "installed" stub models (the default one and the light
 * one, so that one can be uninstalled), an in-memory MQTT broker and a fake Frigate. Both stay up for the whole run.
 */
export default async function globalSetup() {
  rmSync(DATA_ROOT, { recursive: true, force: true });
  const model = stubModel(STUB_SPECIES);
  for (const browser of BROWSERS) {
    const directory = join(dataDir(browser), 'cache', 'models');
    mkdirSync(directory, { recursive: true });
    for (const { id, version } of models.models.filter(({ id }) => id === 'default' || id === 'light')) {
      const file = id === 'default' ? 'birds' : `birds-${id}`;
      writeFileSync(join(directory, `${file}.onnx`), model);
      // The published version: the model counts as installed and up to date.
      writeFileSync(join(directory, `${file}.json`), JSON.stringify({ version }));
    }
  }

  const broker = await Aedes.createBroker();
  const mqtt = createServer(broker.handle);
  await new Promise<void>((resolve, reject) => {
    mqtt.once('error', reject);
    mqtt.listen(BROKER_PORT, '127.0.0.1', resolve);
  });
  const frigate = await startFakeFrigate(FRIGATE_PORT);

  return async () => {
    frigate.closeAllConnections();
    await new Promise(resolve => frigate.close(resolve));
    await new Promise<void>(resolve => broker.close(() => resolve()));
    await new Promise(resolve => mqtt.close(resolve));
  };
}
