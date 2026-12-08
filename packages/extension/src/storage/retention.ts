// Trash Log retention. Default keeps entries 60 days, the same window Google Photos
// keeps items in Trash. Manual retention lets the user pick another window or keep
// entries until they clear them.
import type { Settings } from './settings';
import type { KeyValueStore } from './kv';
import { GOOGLE_TRASH_RETENTION_DAYS, clearEntriesOlderThan, loadTrashLog, type TrashLogBatch } from './trashLog';

export const DEFAULT_RETENTION_DAYS = GOOGLE_TRASH_RETENTION_DAYS;
/** Choices offered for manual retention. Null means keep until cleared. */
export const MANUAL_RETENTION_CHOICES: (number | null)[] = [30, 90, 180, 365, null];

export function retentionDays(settings: Pick<Settings, 'retentionMode' | 'manualRetentionDays'>): number | null {
  return settings.retentionMode === 'MANUAL' ? settings.manualRetentionDays : DEFAULT_RETENTION_DAYS;
}

/** Removes entries past the retention window. Returns the remaining log. */
export async function applyRetention(store: KeyValueStore, settings: Settings, now = Date.now()): Promise<TrashLogBatch[]> {
  const days = retentionDays(settings);
  if (days === null) return loadTrashLog(store);
  return clearEntriesOlderThan(store, days, now);
}
