import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { modelPath, renameOldModelFiles, uploadedModelPath } from '../../server/utils/classifier';
import { onAppEvent } from '../../server/utils/events';
import { MODEL_IMPORTED, type ModelId } from '../../shared/utils/model';
import { translator } from '../../server/utils/i18n';
import { MODEL_CATALOG } from '../../server/utils/model-catalog';
import {
  installedModelVersion,
  modelState,
  modelDownload,
  recordModelVersion,
  startModelDownload,
  uninstallModel,
} from '../../server/utils/model-download';

const settle = () => vi.waitFor(() => expect(modelDownload().status).not.toBe('downloading'));

const install = (id: ModelId) => {
  mkdirSync(dirname(uploadedModelPath(id)), { recursive: true });
  writeFileSync(uploadedModelPath(id), 'model');
  recordModelVersion(id, MODEL_CATALOG.find(model => model.id === id)!.version);
};

afterEach(() => {
  vi.unstubAllGlobals();
  for (const { id } of MODEL_CATALOG) {
    rmSync(uploadedModelPath(id), { force: true });
    recordModelVersion(id, null);
  }
});

describe('téléchargement du modèle', () => {
  it('refuse un fichier dont l’empreinte ne correspond pas, sans rien laisser derrière', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(new Uint8Array([1, 2, 3]))),
    );
    startModelDownload();
    expect(modelDownload().status).toBe('downloading');
    await settle();

    expect(modelDownload(translator('fr'))).toEqual({
      status: 'failed',
      model: 'europe',
      error: expect.stringContaining('empreinte'),
    });
    expect(modelDownload()).toEqual({ status: 'failed', model: 'europe', error: expect.stringContaining('checksum') });
    expect(existsSync(uploadedModelPath())).toBe(false);
    expect(existsSync(`${uploadedModelPath()}.download`)).toBe(false);
    expect(installedModelVersion()).toBeNull();
  });

  it('signale un serveur qui ne trouve pas le fichier', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('Not Found', { status: 404 })),
    );
    startModelDownload();
    await settle();
    expect(modelDownload(translator('fr'))).toEqual({
      status: 'failed',
      model: 'europe',
      error: 'le serveur répond 404',
    });
    expect(modelDownload()).toEqual({ status: 'failed', model: 'europe', error: 'the server answered 404' });
  });

  it('announces its start and its end to the browsers that follow it', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('Not Found', { status: 404 })),
    );
    const events: string[] = [];
    const stop = onAppEvent(event => events.push(event.type));
    startModelDownload();
    await settle();
    stop();

    expect(events).toEqual(['model', 'model']);
  });

  it('va chercher la version annoncée', async () => {
    const fetch = vi.fn(async () => new Response('Not Found', { status: 404 }));
    vi.stubGlobal('fetch', fetch);
    startModelDownload();
    await settle();
    expect(fetch).toHaveBeenCalledWith(MODEL_CATALOG.find(model => model.id === 'europe')!.url, expect.anything());
  });

  it('annonce le modèle choisi et l’état de chacun', () => {
    const state = modelState();
    expect(state.selected).toBe('europe');
    expect(state.models.map(model => model.id)).toContain('europe');
    expect(state.models.every(model => model.size > 0)).toBe(true);
  });

  it('range chaque modèle publié dans une région et un niveau', () => {
    const models = modelState().models;
    expect(models.filter(model => model.region === 'europe').map(model => model.tier)).toEqual([
      'light',
      'default',
      'accurate',
    ]);
    expect(models.filter(model => model.region === 'europe').map(model => model.id)).toEqual([
      'europe-light',
      'europe',
      'europe-accurate',
    ]);
    expect(models.filter(model => model.region === 'world').map(model => model.id)).toEqual([
      'world',
      'world-accurate',
    ]);
  });

  it('ne télécharge pas un modèle qui n’est pas publié', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    startModelDownload('unknown' as ModelId);
    expect(modelDownload().status).not.toBe('downloading');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('désinstalle un modèle qui n’est ni utilisé ni le dernier', () => {
    install('europe');
    install('europe-light');
    expect(modelState().models.find(model => model.id === 'europe-light')?.removable).toBe(true);

    uninstallModel('europe-light');
    expect(existsSync(uploadedModelPath('europe-light'))).toBe(false);
    expect(installedModelVersion('europe-light')).toBeNull();
    expect(installedModelVersion('europe')).not.toBeNull();
  });

  it('garde le modèle utilisé et le dernier modèle installé', () => {
    install('europe');
    expect(() => uninstallModel('europe')).toThrow(/only installed|in use/);

    install('europe-light');
    expect(() => uninstallModel('europe')).toThrow(/in use/);
    expect(modelState().models.find(model => model.id === 'europe')?.removable).toBe(false);
    expect(existsSync(uploadedModelPath('europe'))).toBe(true);
  });

  it('renomme les fichiers des modèles européens d’avant la région, avec leur version', () => {
    const folder = dirname(uploadedModelPath('europe'));
    mkdirSync(folder, { recursive: true });
    const old = (name: string) => join(folder, name);
    writeFileSync(old('birds.onnx'), 'model');
    writeFileSync(old('birds.json'), JSON.stringify({ version: 'convnext_v2_tiny_eu-common256px' }));
    writeFileSync(old('birds-light.onnx'), 'model');
    // Already downloaded under its new name: the old file is left alone.
    install('europe-accurate');
    writeFileSync(old('birds-accurate.onnx'), 'old model');

    expect(renameOldModelFiles()).toEqual(['europe-light', 'europe']);
    expect(modelPath('europe')).toBe(uploadedModelPath('europe'));
    expect(installedModelVersion('europe')).toBe('convnext_v2_tiny_eu-common256px');
    expect(installedModelVersion('europe-light')).toBe(MODEL_IMPORTED);
    expect(existsSync(old('birds.onnx')) || existsSync(old('birds.json')) || existsSync(old('birds-light.onnx'))).toBe(
      false,
    );
    expect(existsSync(old('birds-accurate.onnx'))).toBe(true);
    expect(renameOldModelFiles()).toEqual([]);
    rmSync(old('birds-accurate.onnx'));
  });

  it('refuse un modèle qui n’est pas installé', () => {
    install('europe');
    expect(() => uninstallModel('europe-light')).toThrow(/not installed/);
  });
});
