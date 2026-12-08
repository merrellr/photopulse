import { describe, expect, it } from 'vitest';
import { memoryStore } from './kv';
import { applyRetention, retentionDays } from './retention';
import { DEFAULT_SETTINGS } from './settings';
import { appendTrashBatch, type TrashLogBatch } from './trashLog';

const DAY = 86_400_000;
const NOW = 400 * DAY;
const batch = (id: string, ageDays: number): TrashLogBatch => ({
  batchId: id, createdAt: NOW - ageDays * DAY, accountKey: null, trashMode: 'CONFIRM',
  items: [{ id, category: 'PHOTO', reason: 'similar', groupId: 'g', thumbUrl: null }],
  failedIds: [], restoredIds: [], restoredAt: null,
});

async function seeded() {
  const store = memoryStore();
  for (const [id, age] of [['a', 10], ['b', 70], ['c', 200]] as const) await appendTrashBatch(store, batch(id, age));
  return store;
}

describe('Trash Log retention', () => {
  it('defaults to 60 days', async () => {
    expect(retentionDays(DEFAULT_SETTINGS)).toBe(60);
    const kept = await applyRetention(await seeded(), DEFAULT_SETTINGS, NOW);
    expect(kept.map((b) => b.batchId)).toEqual(['a']);
  });

  it('honors manual retention, including keep until cleared', async () => {
    const manual = { ...DEFAULT_SETTINGS, retentionMode: 'MANUAL' as const, manualRetentionDays: 180 };
    expect((await applyRetention(await seeded(), manual, NOW)).map((b) => b.batchId)).toEqual(['b', 'a']);
    const forever = { ...manual, manualRetentionDays: null };
    expect(await applyRetention(await seeded(), forever, NOW)).toHaveLength(3);
  });
});
