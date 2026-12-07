import { DEFAULT_THROTTLE, type ThrottleMode } from '../config/throttle';
import { DEFAULT_SENSITIVITY, DEFAULT_WEIGHTS, type KeeperWeights, type SensitivityPreset } from '../config/sensitivity';
import { STORAGE_KEYS, type KeyValueStore } from './kv';

export type TrashMode = 'CONFIRM' | 'AUTO';
export type ReviewMode = 'AUTO_SELECT' | 'MANUAL_REVIEW';

export interface Settings {
  throttle: ThrottleMode;
  trashMode: TrashMode;
  reviewMode: ReviewMode;
  sensitivity: SensitivityPreset;
  weights: KeeperWeights;
  suppressApplyPrompt: boolean;
  /** Screenshots stay confirmation only unless the user turns this on. */
  autoTrashScreenshots: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  throttle: DEFAULT_THROTTLE,
  trashMode: 'CONFIRM',
  reviewMode: 'AUTO_SELECT',
  sensitivity: DEFAULT_SENSITIVITY,
  weights: DEFAULT_WEIGHTS,
  suppressApplyPrompt: false,
  autoTrashScreenshots: false,
};

export async function loadSettings(store: KeyValueStore): Promise<Settings> {
  const saved = await store.get<Partial<Settings>>(STORAGE_KEYS.settings);
  return { ...DEFAULT_SETTINGS, ...saved, weights: { ...DEFAULT_WEIGHTS, ...saved?.weights } };
}

export async function saveSettings(store: KeyValueStore, settings: Settings): Promise<void> {
  await store.set(STORAGE_KEYS.settings, settings);
}
