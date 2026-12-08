import { describe, expect, it } from 'vitest';
import { memoryStore } from './kv';
import { appendTrashBatch, clearEntriesOlderThan, loadTrashLog, markRestored, trashLogToCsv, undoableIds, type TrashLogBatch } from './trashLog';

const DAY = 86_400_000;
const batch = (id: string, createdAt: number): TrashLogBatch => ({
  batchId: id, createdAt, accountKey: 'k', trashMode: 'CONFIRM',
  items: [
    { id: `${id}1`, category: 'PHOTO', reason: 'similar', groupId: 'g', thumbUrl: null },
    { id: `${id}2`, category: 'SCREENSHOT', reason: 'blurry, "old"', groupId: 'g', thumbUrl: null },
  ],
  failedIds: [], restoredIds: [], restoredAt: null,
});

describe('trash log', () => {
  it('records, restores and clears batches', async () => {
    const store = memoryStore();
    const now = 100 * DAY;
    await appendTrashBatch(store, batch('old', now - 40 * DAY));
    await appendTrashBatch(store, batch('new', now - DAY));
    await markRestored(store, 'new', ['new1'], now);
    const log = await loadTrashLog(store);
    expect(log.map((b) => b.batchId)).toEqual(['new', 'old']);
    expect(undoableIds(log[0], now)).toEqual(['new2']);
    expect(await clearEntriesOlderThan(store, 30, now)).toHaveLength(1);
  });

  it('offers no undo past the 60 day Google Trash window', () => {
    expect(undoableIds(batch('x', 0), 61 * DAY)).toEqual([]);
  });

  it('exports CSV with escaping', () => {
    const csv = trashLogToCsv([batch('b', 0)]);
    const lines = csv.trim().split('\r\n');
    expect(lines[0]).toBe('batchId,createdAt,trashMode,itemId,category,reason,status');
    expect(lines[2]).toContain('"blurry, ""old"""');
    expect(lines).toHaveLength(3);
  });
});
