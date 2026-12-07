// Local Trash Log: every trash action is recorded in chrome.storage.local so the user
// can review it, undo it (restore from Google Photos Trash) and export it.
import type { ReviewCategory } from '../shared/types';
import { STORAGE_KEYS, type KeyValueStore } from './kv';

/** Google Photos keeps trashed items for 60 days. Undo is offered inside that window. */
export const GOOGLE_TRASH_RETENTION_DAYS = 60;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface TrashLogItem {
  id: string;
  category: ReviewCategory;
  reason: string;
  groupId: string;
  thumbUrl: string | null;
}

export interface TrashLogBatch {
  batchId: string;
  createdAt: number;
  accountKey: string | null;
  trashMode: 'CONFIRM' | 'AUTO';
  items: TrashLogItem[];
  /** Items the adapter could not verify as trashed. */
  failedIds: string[];
  restoredIds: string[];
  restoredAt: number | null;
}

export async function loadTrashLog(store: KeyValueStore): Promise<TrashLogBatch[]> {
  return (await store.get<TrashLogBatch[]>(STORAGE_KEYS.trashLog)) ?? [];
}

async function update(store: KeyValueStore, fn: (log: TrashLogBatch[]) => TrashLogBatch[]) {
  const next = fn(await loadTrashLog(store));
  await store.set(STORAGE_KEYS.trashLog, next);
  return next;
}

export const appendTrashBatch = (store: KeyValueStore, batch: TrashLogBatch) =>
  update(store, (log) => [batch, ...log]);

export const markRestored = (store: KeyValueStore, batchId: string, restoredIds: string[], at = Date.now()) =>
  update(store, (log) =>
    log.map((b) =>
      b.batchId === batchId
        ? { ...b, restoredIds: Array.from(new Set([...b.restoredIds, ...restoredIds])), restoredAt: at }
        : b,
    ),
  );

export const clearEntriesOlderThan = (store: KeyValueStore, days: number, now = Date.now()) =>
  update(store, (log) => log.filter((b) => now - b.createdAt < days * DAY_MS));

export const clearAllEntries = (store: KeyValueStore) => update(store, () => []);

/** Items that were trashed, not yet restored, and still inside Google's retention window. */
export function undoableIds(batch: TrashLogBatch, now = Date.now()): string[] {
  if (now - batch.createdAt >= GOOGLE_TRASH_RETENTION_DAYS * DAY_MS) return [];
  return batch.items
    .map((i) => i.id)
    .filter((id) => !batch.failedIds.includes(id) && !batch.restoredIds.includes(id));
}

export function trashLogToJson(log: TrashLogBatch[]): string {
  return JSON.stringify({ app: 'PhotoPulse', exportedAt: new Date().toISOString(), batches: log }, null, 2);
}

const CSV_COLUMNS = ['batchId', 'createdAt', 'trashMode', 'itemId', 'category', 'reason', 'status'] as const;

function csvCell(value: string): string {
  return /[",\n\r]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

export function trashLogToCsv(log: TrashLogBatch[]): string {
  const rows: string[] = [CSV_COLUMNS.join(',')];
  for (const b of log) {
    for (const item of b.items) {
      const status = b.restoredIds.includes(item.id) ? 'restored' : b.failedIds.includes(item.id) ? 'failed' : 'trashed';
      rows.push(
        [b.batchId, new Date(b.createdAt).toISOString(), b.trashMode, item.id, item.category, item.reason, status]
          .map(csvCell)
          .join(','),
      );
    }
  }
  return rows.join('\r\n') + '\r\n';
}
