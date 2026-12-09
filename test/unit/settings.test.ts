import { useRuntimeConfig } from 'nitro/runtime-config';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getSettings,
  onSettingsChange,
  publicSettings,
  resetSettingsCache,
  saveSettings,
} from '../../server/utils/settings';
import { brokerKey } from '../../server/utils/mqtt';
import { settingTable } from '../../server/database/schema';
import { useDrizzle } from '../../server/utils/drizzle';

const storedKeys = () =>
  useDrizzle()
    .select()
    .from(settingTable)
    .all()
    .map(({ key }) => key)
    .sort();

beforeEach(() => {
  useDrizzle().delete(settingTable).run();
  resetSettingsCache();
});

afterEach(() => {
  delete (useRuntimeConfig() as Record<string, unknown>).frigateReadOnly;
});

describe('Frigate en lecture seule', () => {
  it('est désactivé par défaut et se règle en administration', () => {
    expect(getSettings().frigateReadOnly).toBe(false);
    expect(publicSettings().frigateReadOnlyLocked).toBe(false);

    saveSettings({ frigateReadOnly: true });
    expect(getSettings().frigateReadOnly).toBe(true);
  });

  it('est imposé par la variable d’environnement, sans écraser le choix enregistré', () => {
    saveSettings({ frigateReadOnly: false });
    (useRuntimeConfig() as Record<string, unknown>).frigateReadOnly = 'true';

    expect(getSettings().frigateReadOnly).toBe(true);
    expect(publicSettings().frigateReadOnlyLocked).toBe(true);

    saveSettings({ frigateReadOnly: false, visitGapSeconds: 90 });
    expect(getSettings()).toMatchObject({ frigateReadOnly: true, visitGapSeconds: 90 });

    delete (useRuntimeConfig() as Record<string, unknown>).frigateReadOnly;
    expect(getSettings().frigateReadOnly).toBe(false);
  });
});

describe('réglages', () => {
  it('reprennent les variables d’environnement tant que rien n’est enregistré', () => {
    expect(getSettings()).toMatchObject({
      frigateUrl: 'http://frigate.test:5000',
      mqttUrl: '',
      mqttTopicPrefix: 'frigate',
      sureSpeciesScore: 0.7,
      visitGapSeconds: 60,
    });
  });

  it('s’enregistrent en base et survivent à un redémarrage', () => {
    saveSettings({ mqttUrl: 'mqtt://broker.test:1883', visitGapSeconds: 90 });
    resetSettingsCache();

    expect(getSettings()).toMatchObject({ mqttUrl: 'mqtt://broker.test:1883', visitGapSeconds: 90 });
    // Only modified settings are written: the others still follow the environment.
    expect(storedKeys()).toEqual(['mqttUrl', 'visitGapSeconds']);
  });

  it('ne montrent jamais le mot de passe, et le gardent quand il n’est pas renvoyé', () => {
    saveSettings({ mqttPassword: 'secret' });
    saveSettings({ mqttUsername: 'oizo', mqttPassword: undefined });

    expect(getSettings().mqttPassword).toBe('secret');
    expect(publicSettings()).not.toHaveProperty('mqttPassword');
    expect(publicSettings().mqttPasswordSet).toBe(true);

    saveSettings({ mqttPassword: '' });
    expect(publicSettings().mqttPasswordSet).toBe(false);
  });

  it('refusent des seuils dans le désordre', () => {
    expect(() => saveSettings({ minSpeciesScore: 0.8, sureSpeciesScore: 0.5 })).toThrow();
    expect(storedKeys()).toEqual([]);
  });

  it('ignorent une valeur invalide, pas les autres', () => {
    const updatedAt = new Date();
    useDrizzle()
      .insert(settingTable)
      .values([
        { key: 'visitGapSeconds', value: -4, updatedAt },
        { key: 'retentionDays', value: 30, updatedAt },
      ])
      .run();

    expect(getSettings()).toMatchObject({ visitGapSeconds: 60, retentionDays: 30 });
  });

  it('préviennent d’un changement, ce qui relance l’écoute seulement si le broker change', () => {
    const listener = vi.fn();
    const stop = onSettingsChange(listener);

    saveSettings({ retentionDays: 10 });
    saveSettings({ mqttUrl: 'mqtt://autre.test' });
    stop();

    const [[afterRetention, beforeRetention], [afterBroker, beforeBroker]] = listener.mock.calls;
    expect(brokerKey(afterRetention)).toBe(brokerKey(beforeRetention));
    expect(brokerKey(afterBroker)).not.toBe(brokerKey(beforeBroker));
  });
});
