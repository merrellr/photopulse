// Groups scored items into review groups: similar shots, plus single low quality shots.
import type { SensitivityProfile } from '../config/sensitivity';
import { hammingHex } from '../workers/imageMath';
import type { ReviewGroup, ReviewItem } from './types';

let groupCounter = 0;
const newGroupId = () => `g${Date.now().toString(36)}${(groupCounter++).toString(36)}`;

/**
 * Clusters items of the same category whose dHash is within the preset's Hamming distance
 * of any member. Items arrive in grid order, so clusters stay local in time.
 * Videos are not grouped here: Review Videos is staged for a later release.
 */
export function buildGroups(items: ReviewItem[], profile: SensitivityProfile): ReviewGroup[] {
  const clusters: ReviewItem[][] = [];
  for (const item of items) {
    if (item.category === 'VIDEO' || !item.metrics) continue;
    const home = clusters.find(
      (c) =>
        c[0].category === item.category &&
        c.some((m) => hammingHex(m.metrics!.dHash, item.metrics!.dHash) <= profile.similarMaxHamming),
    );
    if (home) home.push(item);
    else clusters.push([item]);
  }
  const groups: ReviewGroup[] = [];
  for (const cluster of clusters) {
    const kind = cluster.length >= 2 ? 'SIMILAR' : cluster[0].flags.length > 0 ? 'LOW_QUALITY' : null;
    if (!kind) continue;
    groups.push({
      id: newGroupId(),
      category: cluster[0].category,
      kind,
      items: cluster,
      suggestedKeeperIds: [],
      keeperIds: [],
      status: 'OPEN',
      touched: false,
      confirmedAt: null,
    });
  }
  return groups;
}
