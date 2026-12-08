// The ONLY place for pacing numbers: delays, concurrency, lookahead and batch sizes.
// No other file may hard code any of these. Tune values here.
import type { Pacing } from '../shared/types';

export type ThrottleMode = 'ECO' | 'BALANCED' | 'TURBO';
export const DEFAULT_THROTTLE: ThrottleMode = 'ECO';

export interface ThrottleProfile {
  /** Date buckets read ahead per scan step, as [min, max]. The engine picks within the range. */
  lookaheadBuckets: [number, number];
  /** Scoring Web Workers running in parallel. */
  workerConcurrency: number;
  /** Thumbnails fetched per FETCH_ITEM_MEDIA call. */
  mediaFetchBatch: number;
  /** Items per trash or restore call. */
  trashBatchSize: number;
  /** Rest between scan steps, as a random range in ms. */
  stepRestMs: [number, number];
  pacing: Pacing;
}

export const THROTTLE_PROFILES: Record<ThrottleMode, ThrottleProfile> = {
  ECO: {
    lookaheadBuckets: [1, 2],
    workerConcurrency: 1,
    mediaFetchBatch: 4,
    trashBatchSize: 10,
    stepRestMs: [1500, 3000],
    pacing: { actionDelayMs: [600, 1200], scrollDelayMs: [900, 1600], maxScrollSteps: 60 },
  },
  BALANCED: {
    lookaheadBuckets: [3, 4],
    workerConcurrency: 2,
    mediaFetchBatch: 8,
    trashBatchSize: 20,
    stepRestMs: [700, 1400],
    pacing: { actionDelayMs: [350, 700], scrollDelayMs: [500, 900], maxScrollSteps: 90 },
  },
  TURBO: {
    lookaheadBuckets: [4, 4],
    workerConcurrency: 4,
    mediaFetchBatch: 16,
    trashBatchSize: 30,
    stepRestMs: [250, 600],
    pacing: { actionDelayMs: [200, 400], scrollDelayMs: [300, 600], maxScrollSteps: 120 },
  },
};

/** Adapter wait limits. Shared by every mode. */
export const ADAPTER_TIMING = {
  pollMs: 100,
  elementTimeoutMs: 8000,
  verifyTimeoutMs: 15000,
  statusWatchMs: 2000,
};

/** Thumbnail size requested for scoring. */
export const SCORING_THUMB_EDGE = 512;
/** Image size requested for collages. */
export const COLLAGE_THUMB_EDGE = 1024;

/** Back off multiplier applied to rests after a slow or failed step. */
export const BACKOFF = { factor: 2, maxMultiplier: 8 };

export function randomInRange([min, max]: [number, number]): number {
  return Math.round(min + Math.random() * (max - min));
}

export function pickLookahead(mode: ThrottleMode): number {
  return randomInRange(THROTTLE_PROFILES[mode].lookaheadBuckets);
}
