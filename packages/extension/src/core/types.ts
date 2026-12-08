import type { ItemMetrics, ReviewCategory } from '../shared/types';

export type QualityFlag = 'BLURRY' | 'EYES_CLOSED';

export interface ReviewItem {
  id: string;
  bucketKey: string;
  bucketLabel: string;
  category: ReviewCategory;
  thumbUrl: string | null;
  metrics: ItemMetrics | null;
  flags: QualityFlag[];
}

export type GroupKind = 'SIMILAR' | 'LOW_QUALITY';
export type GroupStatus = 'OPEN' | 'CONFIRMED' | 'TRASHED';

export interface ReviewGroup {
  id: string;
  category: ReviewCategory;
  kind: GroupKind;
  items: ReviewItem[];
  /** What PhotoPulse suggests keeping, from the current weights. */
  suggestedKeeperIds: string[];
  /** What will actually be kept. Everything else goes to Trash on confirm. */
  keeperIds: string[];
  status: GroupStatus;
  /** True once the user changed keepers by hand. Apply tuning skips these. */
  touched: boolean;
  confirmedAt: number | null;
}
