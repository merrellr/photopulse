import type { ReviewGroup } from '../core/types';
import { COLLAGE_MIN_PHOTOS } from './layouts';

/** Similar photo groups with at least 3 photos can become collages. */
export function collageEligibleGroups(groups: ReviewGroup[]): ReviewGroup[] {
  return groups.filter((g) => g.kind === 'SIMILAR' && g.items.length >= COLLAGE_MIN_PHOTOS && g.category !== 'VIDEO');
}
