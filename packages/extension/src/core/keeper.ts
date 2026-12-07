// Keeper scoring and quiet adaptive weight nudging.
import { DEFAULT_WEIGHTS, TUNING, type KeeperWeights } from '../config/sensitivity';
import type { ReviewMode } from '../storage/settings';
import type { ReviewGroup, ReviewItem } from './types';

type Features = Record<keyof KeeperWeights, number>;
const KEYS = Object.keys(DEFAULT_WEIGHTS) as (keyof KeeperWeights)[];

/** Features normalized to 0..1 within the group, so weights compare like with like. */
export function groupFeatures(group: ReviewGroup): Map<string, Features> {
  const ms = group.items.map((i) => i.metrics);
  const maxSharp = Math.max(1e-6, ...ms.map((m) => m?.sharpness ?? 0));
  const maxFaces = Math.max(0, ...ms.map((m) => m?.faceCount ?? 0));
  const maxPixels = Math.max(1, ...ms.map((m) => (m ? m.width * m.height : 0)));
  const out = new Map<string, Features>();
  for (const item of group.items) {
    const m = item.metrics;
    out.set(item.id, {
      sharpness: m ? m.sharpness / maxSharp : 0,
      eyesOpen: m?.eyesOpen ?? 0.5,
      faces: maxFaces > 0 ? (m?.faceCount ?? 0) / maxFaces : 0.5,
      resolution: m ? (m.width * m.height) / maxPixels : 0,
    });
  }
  return out;
}

export function scoreItem(f: Features, w: KeeperWeights): number {
  return KEYS.reduce((sum, k) => sum + f[k] * w[k], 0);
}

export function rankItems(group: ReviewGroup, weights: KeeperWeights): ReviewItem[] {
  const features = groupFeatures(group);
  return [...group.items].sort((a, b) => scoreItem(features.get(b.id)!, weights) - scoreItem(features.get(a.id)!, weights));
}

/** SIMILAR groups keep the best item. LOW_QUALITY singles are suggested for Trash. */
export function suggestKeepers(group: ReviewGroup, weights: KeeperWeights): string[] {
  if (group.kind === 'LOW_QUALITY') return [];
  const best = rankItems(group, weights)[0];
  return best ? [best.id] : [];
}

/** Auto Select starts from the suggestion. Manual Review keeps everything until the user decides. */
export function initialKeepers(group: ReviewGroup, mode: ReviewMode): string[] {
  return mode === 'AUTO_SELECT' ? [...group.suggestedKeeperIds] : group.items.map((i) => i.id);
}

/**
 * Quiet nudge after the user picks `chosenId` over the suggested keeper: move weight toward
 * the features where the chosen photo beat the suggestion. Steps are small, every weight
 * stays above a floor and within a fixed drift of its default, and weights sum to 1.
 */
export function nudgeWeights(weights: KeeperWeights, group: ReviewGroup, chosenId: string, suggestedId: string): KeeperWeights {
  if (chosenId === suggestedId) return weights;
  const features = groupFeatures(group);
  const chosen = features.get(chosenId);
  const suggested = features.get(suggestedId);
  if (!chosen || !suggested) return weights;
  const next = { ...weights };
  for (const k of KEYS) {
    const lo = Math.max(TUNING.minWeight, DEFAULT_WEIGHTS[k] - TUNING.maxDriftFromDefault);
    const hi = DEFAULT_WEIGHTS[k] + TUNING.maxDriftFromDefault;
    next[k] = Math.min(hi, Math.max(lo, next[k] + TUNING.learningRate * (chosen[k] - suggested[k])));
  }
  const total = KEYS.reduce((s, k) => s + next[k], 0);
  for (const k of KEYS) next[k] = next[k] / total;
  return next;
}
