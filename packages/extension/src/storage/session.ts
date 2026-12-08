// Saved scan progress, used by the startup resume modal.
import type { ReviewGroup } from '../core/types';
import type { ScanCursor } from '../shared/types';
import { STORAGE_KEYS, type KeyValueStore } from './kv';

export interface SavedSession {
  version: 1;
  accountKey: string | null;
  cursor: ScanCursor | null;
  groups: ReviewGroup[];
  /** Item ids confirmed for Trash but not yet sent (CONFIRM mode, or screenshots in AUTO). */
  readyForTrash: string[];
  stats: SessionStats;
  done: boolean;
  updatedAt: number;
}

export interface SessionStats {
  scanned: number;
  grouped: number;
  trashed: number;
  videos: number;
}

export const EMPTY_STATS: SessionStats = { scanned: 0, grouped: 0, trashed: 0, videos: 0 };

export async function loadSession(store: KeyValueStore): Promise<SavedSession | null> {
  const s = await store.get<SavedSession>(STORAGE_KEYS.session);
  return s && s.version === 1 ? s : null;
}

export const saveSession = (store: KeyValueStore, session: SavedSession) => store.set(STORAGE_KEYS.session, session);
export const clearSession = (store: KeyValueStore) => store.remove(STORAGE_KEYS.session);

/** Saved progress counts only when there is something to come back to. */
export function hasResumableProgress(s: SavedSession | null): s is SavedSession {
  return !!s && (s.stats.scanned > 0 || s.groups.length > 0 || s.readyForTrash.length > 0);
}
