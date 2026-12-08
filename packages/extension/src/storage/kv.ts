// Thin async key value store over chrome.storage.local, with an in memory fallback
// for unit tests. All PhotoPulse data stays on this device.
export interface KeyValueStore {
  get<T>(key: string): Promise<T | undefined>;
  set<T>(key: string, value: T): Promise<void>;
  remove(key: string): Promise<void>;
}

export function chromeLocalStore(): KeyValueStore {
  return {
    async get<T>(key: string) {
      const out = await chrome.storage.local.get(key);
      return out[key] as T | undefined;
    },
    set: (key, value) => chrome.storage.local.set({ [key]: value }),
    remove: (key) => chrome.storage.local.remove(key),
  };
}

export function memoryStore(initial: Record<string, unknown> = {}): KeyValueStore {
  const data = new Map<string, unknown>(Object.entries(structuredClone(initial)));
  return {
    async get<T>(key: string) {
      return data.has(key) ? (structuredClone(data.get(key)) as T) : undefined;
    },
    async set(key, value) {
      data.set(key, structuredClone(value));
    },
    async remove(key) {
      data.delete(key);
    },
  };
}

export const STORAGE_KEYS = {
  settings: 'photopulse.settings',
  session: 'photopulse.session',
  trashLog: 'photopulse.trashLog',
} as const;
