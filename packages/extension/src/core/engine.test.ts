import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdapterRequest, AdapterStatusEvent } from '../shared/messages';
import type { ItemMetrics, PhotoItem } from '../shared/types';
import { STORAGE_KEYS, memoryStore, type KeyValueStore } from '../storage/kv';
import { EMPTY_STATS, type SavedSession } from '../storage/session';
import type { ScoringClient } from '../workers/scoringClient';
import type { AdapterClient } from './adapterClient';
import { PhotoPulseEngine } from './engine';

const ACCOUNT = 'acct1';
const status = (accountKey: string | null = ACCOUNT): AdapterStatusEvent => ({
  type: 'ADAPTER_STATUS_EVENT', state: 'IDLE', view: 'LIBRARY', locale: 'en', localeSupported: true,
  account: accountKey ? { status: 'VERIFIED', accountKey } : { status: 'UNVERIFIED', accountKey: null }, at: 0,
});

const photo = (id: string, bucket: string, label = 'Photo'): PhotoItem => ({
  id, bucketKey: bucket, bucketLabel: bucket, kind: 'PHOTO', thumbUrl: `https://lh3.googleusercontent.com/${id}`, label,
});
const METRICS: Record<string, Partial<ItemMetrics>> = {
  a1: { dHash: '0000000000000000', sharpness: 400 },
  a2: { dHash: '0000000000000001', sharpness: 100 },
  b1: { dHash: 'ffffffffffffffff', sharpness: 400 },
  b2: { dHash: 'fffffffffffffffe', sharpness: 100 },
  s1: { dHash: '00ff00ff00ff00ff', sharpness: 400, faceCount: 0, width: 300, height: 650 },
  s2: { dHash: '00ff00ff00ff00fe', sharpness: 100, faceCount: 0, width: 300, height: 650 },
};

function fakeAdapter(opts: { account?: string | null; trashFails?: boolean } = {}) {
  const calls: AdapterRequest[] = [];
  const client: AdapterClient = {
    async send(request) {
      calls.push(request);
      switch (request.type) {
        case 'REQUEST_ADAPTER_STATUS':
          return status(opts.account === undefined ? ACCOUNT : opts.account) as never;
        case 'SCAN_NEXT_BUCKETS':
          return {
            items: [photo('a1', 'A'), photo('a2', 'A'), photo('b1', 'B'), photo('b2', 'B'), photo('s1', 'S', 'Screenshot'), photo('s2', 'S', 'Screenshot')],
            buckets: [], cursor: { bucketKey: 'S' }, done: true,
          } as never;
        case 'FETCH_ITEM_MEDIA':
          return { media: request.ids.map((id) => ({ id, url: `https://lh3.googleusercontent.com/${id}`, base64: 'AAAA', mimeType: 'image/jpeg' })) } as never;
        case 'STAGE_OR_TRASH_ITEMS': {
          const ids = request.items.map((i) => i.id);
          return (opts.trashFails
            ? { action: 'TRASH', succeededIds: ids.slice(1), failedIds: ids.slice(0, 1), error: { code: 'VERIFY_FAILED' } }
            : { action: 'TRASH', succeededIds: ids, failedIds: [] }) as never;
        }
        case 'RESTORE_TRASH_ITEMS':
          return { restoredIds: request.ids, failedIds: [] } as never;
        case 'CANCEL_ADAPTER_WORK':
          return { cancelled: true } as never;
        case 'RUN_SELECTOR_DIAGNOSTIC':
          return { readOnly: true, at: 0, path: '/', view: 'LIBRARY', locale: 'en', localeSupported: true, account: status().account, selectionActive: false, checks: [], verdict: 'READY' } as never;
      }
    },
    onStatus: () => () => undefined,
  };
  return { client, calls };
}

const fakeScoring = (): ScoringClient => ({
  score: async (id) => ({ faceCount: 1, eyesOpen: 0.9, width: 400, height: 300, faceBoxes: [], faceModelUsed: true, sharpness: 0, dHash: '', ...METRICS[id] }) as ItemMetrics,
  resize: () => undefined,
  faceModelAvailable: async () => true,
  dispose: () => undefined,
});

function makeEngine(store: KeyValueStore, adapter: AdapterClient) {
  const createScoring = vi.fn(() => fakeScoring());
  const reminders = { sync: vi.fn(async () => undefined) };
  const engine = new PhotoPulseEngine({ store, adapter, createScoring, reminders, fetchImage: async () => new Blob(['x']), sleep: async () => undefined });
  return { engine, createScoring, reminders };
}

const savedSession = (accountKey: string | null): SavedSession => ({
  version: 1, accountKey, cursor: { bucketKey: 'A' }, groups: [], readyForTrash: [],
  stats: { ...EMPTY_STATS, scanned: 12 }, done: false, updatedAt: 1,
});

const flush = () => new Promise((r) => setTimeout(r, 0));
const trashCalls = (calls: AdapterRequest[]) => calls.filter((c) => c.type === 'STAGE_OR_TRASH_ITEMS');

describe('PhotoPulseEngine', () => {
  let store: KeyValueStore;
  beforeEach(() => {
    store = memoryStore();
  });

  it('holds all scanning and worker startup until the startup prompt is answered', async () => {
    await store.set(STORAGE_KEYS.session, savedSession(ACCOUNT));
    const { client, calls } = fakeAdapter();
    const { engine, createScoring } = makeEngine(store, client);
    await engine.init();
    expect(engine.getSnapshot().phase).toBe('AWAITING_STARTUP');
    expect(engine.getSnapshot().startup?.options).toEqual(['CONTINUE', 'START_FRESH']);

    await engine.startScan(); // ignored while the modal is open
    engine.resume();
    await flush();
    expect(calls.map((c) => c.type)).toEqual(['REQUEST_ADAPTER_STATUS']);
    expect(createScoring).not.toHaveBeenCalled();

    await engine.chooseStartup('CONTINUE');
    await flush();
    const scan = calls.find((c) => c.type === 'SCAN_NEXT_BUCKETS');
    expect(scan).toMatchObject({ from: { bucketKey: 'A' }, expectedAccountKey: ACCOUNT });
    expect(createScoring).toHaveBeenCalledTimes(1);
  });

  it('offers only Start Fresh when the saved session belongs to another account', async () => {
    await store.set(STORAGE_KEYS.session, savedSession('someone-else'));
    const { client, calls } = fakeAdapter();
    const { engine } = makeEngine(store, client);
    await engine.init();
    expect(engine.getSnapshot().startup).toMatchObject({ options: ['START_FRESH'], reason: 'DIFFERENT_ACCOUNT' });
    await engine.chooseStartup('CONTINUE'); // not offered, ignored
    expect(engine.getSnapshot().phase).toBe('AWAITING_STARTUP');
    await engine.chooseStartup('START_FRESH');
    await flush();
    expect(calls.find((c) => c.type === 'SCAN_NEXT_BUCKETS')).toMatchObject({ from: null });
  });

  it('defaults to ECO, CONFIRM, BALANCED and Auto Select', async () => {
    const { engine } = makeEngine(store, fakeAdapter().client);
    await engine.init();
    expect(engine.getSnapshot().settings).toMatchObject({ throttle: 'ECO', trashMode: 'CONFIRM', sensitivity: 'BALANCED', reviewMode: 'AUTO_SELECT' });
    expect(engine.getSnapshot().phase).toBe('IDLE');
  });

  it('applies AUTO only to groups confirmed after it is switched on, and keeps screenshots confirmation only', async () => {
    const { client, calls } = fakeAdapter();
    const { engine } = makeEngine(store, client);
    await engine.init();
    await engine.startScan();
    const groups = () => engine.getSnapshot().groups;
    expect(groups().map((g) => [g.category, g.items.map((i) => i.id), g.keeperIds])).toEqual([
      ['PHOTO', ['a1', 'a2'], ['a1']],
      ['PHOTO', ['b1', 'b2'], ['b1']],
      ['SCREENSHOT', ['s1', 's2'], ['s1']],
    ]);

    engine.confirmGroup(groups()[0].id); // CONFIRM mode: waits for a click
    expect(engine.getSnapshot().readyForTrash).toEqual(['a2']);
    await engine.updateSettings({ trashMode: 'AUTO' });
    await flush();
    expect(trashCalls(calls)).toHaveLength(0); // switching to AUTO does not touch earlier confirmations

    engine.confirmGroup(groups()[1].id); // newly confirmed under AUTO: trashed right away
    engine.confirmGroup(groups()[2].id); // screenshot: still waits for a click
    await flush();
    await flush();
    expect(trashCalls(calls).map((c) => c.type === 'STAGE_OR_TRASH_ITEMS' && c.items.map((i) => i.id))).toEqual([['b2']]);
    expect(engine.getSnapshot().readyForTrash).toEqual(['a2', 's2']);
    expect(engine.getSnapshot().trashLog[0]).toMatchObject({ trashMode: 'AUTO', items: [{ id: 'b2' }] });

    await engine.moveReadyToTrash();
    expect(engine.getSnapshot().readyForTrash).toEqual([]);
    expect(engine.getSnapshot().stats.trashed).toBe(3);
  });

  it('halts immediately when a trash action is not fully verified', async () => {
    const { client } = fakeAdapter({ trashFails: true });
    const { engine } = makeEngine(store, client);
    await engine.init();
    await engine.startScan();
    for (const g of engine.getSnapshot().groups.slice(0, 2)) engine.confirmGroup(g.id);
    await engine.moveReadyToTrash();
    const s = engine.getSnapshot();
    expect(s.phase).toBe('PAUSED');
    expect(s.haltCode).toBe('VERIFY_FAILED');
    expect(s.trashLog).toHaveLength(1);
  });

  it('shows the apply prompt after an override in Auto Select, and Don\'t ask again suppresses it', async () => {
    const { engine } = makeEngine(store, fakeAdapter().client);
    await engine.init();
    await engine.startScan();
    const [g1, g2] = engine.getSnapshot().groups;
    engine.toggleKeeper(g1.id, 'a2'); // keep the suggestion's rival too: an override
    expect(engine.getSnapshot().showApplyPrompt).toBe(true);
    expect(engine.getSnapshot().settings.weights).not.toEqual((await import('../config/sensitivity')).DEFAULT_WEIGHTS);
    engine.dismissApplyPrompt(true);
    await flush();
    expect(engine.getSnapshot().settings.suppressApplyPrompt).toBe(true);
    engine.toggleKeeper(g2.id, 'b2');
    expect(engine.getSnapshot().showApplyPrompt).toBe(false);
  });

  it('undoes a Trash Log batch through RESTORE_TRASH_ITEMS', async () => {
    const { client, calls } = fakeAdapter();
    const { engine } = makeEngine(store, client);
    await engine.init();
    await engine.startScan();
    engine.confirmGroup(engine.getSnapshot().groups[0].id);
    await engine.moveReadyToTrash();
    const batchId = engine.getSnapshot().trashLog[0].batchId;
    await engine.undoBatch(batchId);
    expect(calls.find((c) => c.type === 'RESTORE_TRASH_ITEMS')).toMatchObject({ ids: ['a2'] });
    expect(engine.getSnapshot().trashLog[0].restoredIds).toEqual(['a2']);
  });

  it('safe test mode blocks every trash and restore action', async () => {
    const { client, calls } = fakeAdapter();
    const { engine } = makeEngine(store, client);
    await engine.init();
    await engine.updateSettings({ safeTestMode: true, trashMode: 'AUTO' });
    await engine.startScan();
    engine.confirmGroup(engine.getSnapshot().groups[0].id);
    await flush();
    await engine.moveReadyToTrash();
    expect(trashCalls(calls)).toHaveLength(0);
    expect(engine.getSnapshot().safeTestBlocked).toBe(true);
    expect(engine.getSnapshot().autoQueue).toEqual(['a2']);

    // Turning it off lets newly confirmed AUTO items continue.
    await engine.updateSettings({ safeTestMode: false });
    await flush();
    await flush();
    expect(trashCalls(calls)).toHaveLength(1);
  });

  it('keeps reminders and retention in step with the Trash Log', async () => {
    const { client } = fakeAdapter();
    const { engine, reminders } = makeEngine(store, client);
    await engine.init();
    expect(reminders.sync).toHaveBeenCalledTimes(1);
    await engine.startScan();
    engine.confirmGroup(engine.getSnapshot().groups[0].id);
    await engine.moveReadyToTrash();
    const lastLog = (reminders.sync.mock.calls.at(-1) as unknown[])[0] as unknown[];
    expect(lastLog).toHaveLength(1);
    await engine.updateSettings({ remindersEnabled: true });
    expect((reminders.sync.mock.calls.at(-1) as unknown[])[1]).toMatchObject({ remindersEnabled: true });
  });

  it('runs the read only diagnostic and keeps the report', async () => {
    const { client, calls } = fakeAdapter();
    const { engine } = makeEngine(store, client);
    await engine.init();
    await engine.runDiagnostic();
    expect(calls.at(-1)?.type).toBe('RUN_SELECTOR_DIAGNOSTIC');
    expect(engine.getSnapshot().diagnostic.report?.verdict).toBe('READY');
  });

  it('orders collage sources with the keeper first', async () => {
    const { client } = fakeAdapter();
    const { engine } = makeEngine(store, client);
    await engine.init();
    await engine.startScan();
    const group = engine.getSnapshot().groups[0];
    engine.toggleKeeper(group.id, 'a2');
    engine.toggleKeeper(group.id, 'a1');
    const sources = await engine.collageSources(group.id);
    expect(sources.map((s) => s.id)).toEqual(['a2', 'a1']);
  });
});
