// Category and quality flags for scored items.
import type { SensitivityProfile } from '../config/sensitivity';
import type { ItemMetrics, PhotoItem, ReviewCategory } from '../shared/types';
import type { QualityFlag } from './types';

const SCREENSHOT_LABEL_HINT = /screenshot|screen shot|screen capture/i;
/** Tall phone screens (19.5:9, 20:9) without faces are very likely screenshots. */
const SCREENSHOT_MIN_ASPECT = 2.0;

/** Heuristic only. Refine once real Google Photos labels and metadata are available. */
export function classifyCategory(item: PhotoItem, metrics: ItemMetrics | null): ReviewCategory {
  if (item.kind === 'VIDEO') return 'VIDEO';
  if (SCREENSHOT_LABEL_HINT.test(item.label)) return 'SCREENSHOT';
  if (metrics && metrics.faceCount === 0 && metrics.width > 0) {
    const aspect = metrics.height / metrics.width;
    if (aspect >= SCREENSHOT_MIN_ASPECT) return 'SCREENSHOT';
  }
  return 'PHOTO';
}

export function qualityFlags(metrics: ItemMetrics | null, profile: SensitivityProfile): QualityFlag[] {
  if (!metrics) return [];
  const flags: QualityFlag[] = [];
  if (metrics.sharpness < profile.blurThreshold) flags.push('BLURRY');
  if (metrics.eyesOpen !== null && metrics.eyesOpen < profile.eyesClosedThreshold) flags.push('EYES_CLOSED');
  return flags;
}
