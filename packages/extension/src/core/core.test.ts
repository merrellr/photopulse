import { describe, expect, it } from 'vitest';
import { DEFAULT_WEIGHTS, SENSITIVITY_PROFILES, TUNING } from '../config/sensitivity';
import type { ItemMetrics } from '../shared/types';
import { EMPTY_STATS, type SavedSession } from '../storage/session';
import { buildGroups } from './grouping';
import { nudgeWeights, suggestKeepers } from './keeper';
import { startupPrompt } from './startup';
import type { ReviewItem } from './types';

const metrics = (over: Partial<ItemMetrics>): ItemMetrics => ({
  sharpness: 200, faceCount: 1, eyesOpen: 0.9, dHash: '0000000000000000', width: 400, height: 300, faceBoxes: [], faceModelUsed: true, ...over,
});
const item = (id: string, m: Partial<ItemMetrics>, flags: ReviewItem['flags'] = []): ReviewItem => ({
  id, bucketKey: 'b', bucketLabel: 'B', category: 'PHOTO', thumbUrl: null, metrics: metrics(m), flags,
});

describe('startupPrompt', () => {
  const session: SavedSession = {
    version: 1, accountKey: 'acct1', cursor: { bucketKey: 'x' }, groups: [], readyForTrash: [],
    stats: { ...EMPTY_STATS, scanned: 10 }, done: false, updatedAt: 0,
  };
  it('shows nothing without saved progress', () => {
    expect(startupPrompt(null, { status: 'VERIFIED', accountKey: 'acct1' })).toBeNull();
    expect(startupPrompt({ ...session, stats: EMPTY_STATS }, null)).toBeNull();
  });
  it('offers both choices only for the same verified account', () => {
    expect(startupPrompt(session, { status: 'VERIFIED', accountKey: 'acct1' })?.options).toEqual(['CONTINUE', 'START_FRESH']);
  });
  it('offers only Start Fresh for a different, unverified or missing account', () => {
    expect(startupPrompt(session, { status: 'VERIFIED', accountKey: 'acct2' })).toMatchObject({ options: ['START_FRESH'], reason: 'DIFFERENT_ACCOUNT' });
    expect(startupPrompt(session, { status: 'UNVERIFIED', accountKey: null })).toMatchObject({ options: ['START_FRESH'], reason: 'ACCOUNT_UNVERIFIED' });
    expect(startupPrompt({ ...session, accountKey: null }, { status: 'VERIFIED', accountKey: 'acct1' })).toMatchObject({ options: ['START_FRESH'] });
    expect(startupPrompt(session, null)).toMatchObject({ options: ['START_FRESH'], reason: 'NO_PHOTOS_TAB' });
  });
});

describe('grouping and keepers', () => {
  const profile = SENSITIVITY_PROFILES.BALANCED;
  it('groups similar hashes and flags low quality singles', () => {
    const groups = buildGroups(
      [
        item('a', { dHash: '0000000000000000', sharpness: 300 }),
        item('b', { dHash: '0000000000000003', sharpness: 100 }),
        item('c', { dHash: 'ffffffffffffffff', sharpness: 10 }, ['BLURRY']),
        item('d', { dHash: '00ff00ff00ff00ff', sharpness: 500 }),
      ],
      profile,
    );
    expect(groups.map((g) => [g.kind, g.items.map((i) => i.id)])).toEqual([
      ['SIMILAR', ['a', 'b']],
      ['LOW_QUALITY', ['c']],
    ]);
    expect(suggestKeepers(groups[0], DEFAULT_WEIGHTS)).toEqual(['a']);
    expect(suggestKeepers(groups[1], DEFAULT_WEIGHTS)).toEqual([]);
  });

  it('nudges weights quietly, within bounds, summing to 1', () => {
    const [group] = buildGroups(
      [item('sharp', { sharpness: 400, eyesOpen: 0.1 }), item('eyes', { sharpness: 100, eyesOpen: 1, dHash: '0000000000000001' })],
      profile,
    );
    let w = DEFAULT_WEIGHTS;
    for (let i = 0; i < 200; i++) w = nudgeWeights(w, group, 'eyes', 'sharp');
    const total = Object.values(w).reduce((a, b) => a + b, 0);
    expect(total).toBeCloseTo(1, 6);
    expect(w.eyesOpen).toBeGreaterThan(DEFAULT_WEIGHTS.eyesOpen);
    for (const v of Object.values(w)) expect(v).toBeGreaterThanOrEqual(TUNING.minWeight / 2);
    expect(Math.abs(w.sharpness - DEFAULT_WEIGHTS.sharpness)).toBeLessThanOrEqual(TUNING.maxDriftFromDefault + 0.1);
  });
});
