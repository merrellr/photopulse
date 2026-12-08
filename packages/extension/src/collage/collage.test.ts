import { describe, expect, it } from 'vitest';
import type { ReviewGroup } from '../core/types';
import { focalCrop } from './crop';
import { collageEligibleGroups } from './eligibility';
import { COLLAGE_LAYOUTS, LAYOUT_SPECS, autoLayout, layoutCells } from './layouts';

const within = (r: { x: number; y: number; w: number; h: number }, W: number, H: number) =>
  r.x >= -0.01 && r.y >= -0.01 && r.x + r.w <= W + 0.01 && r.y + r.h <= H + 0.01;
const overlap = (a: { x: number; y: number; w: number; h: number }, b: typeof a) =>
  a.x < b.x + b.w - 0.01 && b.x < a.x + a.w - 0.01 && a.y < b.y + b.h - 0.01 && b.y < a.y + a.h - 0.01;

describe('face safe focal crop', () => {
  it('keeps the requested aspect and stays inside the image', () => {
    const c = focalCrop(4000, 3000, 1, []);
    expect(c.w / c.h).toBeCloseTo(1);
    expect(within(c, 4000, 3000)).toBe(true);
    expect(c.x).toBeCloseTo(500); // centered horizontally without faces
  });

  it('centers on a face near the edge without cutting it', () => {
    const face = { x: 0.82, y: 0.3, w: 0.12, h: 0.18 };
    const c = focalCrop(4000, 3000, 0.5, [face]);
    expect(c.facesInside).toBe(true);
    expect(within(c, 4000, 3000)).toBe(true);
    const faceCenterX = (face.x + face.w / 2) * 4000;
    expect(faceCenterX).toBeGreaterThan(c.x);
    expect(faceCenterX).toBeLessThan(c.x + c.w);
  });

  it('keeps every face of a group inside a wide crop', () => {
    const faces = [{ x: 0.1, y: 0.4, w: 0.08, h: 0.12 }, { x: 0.45, y: 0.35, w: 0.08, h: 0.12 }];
    const c = focalCrop(3000, 4000, 1.6, faces);
    expect(c.facesInside).toBe(true);
  });

  it('keeps the largest face whole when all faces cannot fit', () => {
    const big = { x: 0.6, y: 0.2, w: 0.25, h: 0.3 };
    const c = focalCrop(4000, 3000, 0.4, [{ x: 0.02, y: 0.5, w: 0.05, h: 0.07 }, big]);
    expect(c.facesInside).toBe(false);
    expect(big.x * 4000).toBeGreaterThanOrEqual(c.x);
    expect((big.x + big.w) * 4000).toBeLessThanOrEqual(c.x + c.w + 0.5);
  });
});

describe('collage layouts', () => {
  for (const layout of COLLAGE_LAYOUTS) {
    it(`${layout} fills the canvas with non overlapping cells`, () => {
      const { width, height, maxImages } = LAYOUT_SPECS[layout];
      for (const n of [3, 4, 5, 7, 9]) {
        const cells = layoutCells(layout, n, width, height, 24);
        expect(cells).toHaveLength(Math.min(n, maxImages));
        for (const c of cells) expect(within(c, width, height)).toBe(true);
        for (let i = 0; i < cells.length; i++) for (let j = i + 1; j < cells.length; j++) expect(overlap(cells[i], cells[j])).toBe(false);
      }
    });
  }

  it('makes the hero cell the largest in Hero Spotlight', () => {
    const [hero, ...rest] = layoutCells('HERO_SPOTLIGHT', 4, 2048, 1366, 0);
    for (const c of rest) expect(hero.w * hero.h).toBeGreaterThan(c.w * c.h);
  });

  it('picks a layout by photo count', () => {
    expect([3, 4, 5, 8].map(autoLayout)).toEqual(['HERO_SPOTLIGHT', 'BURST_GRID', 'MOMENT_STRIP', 'STORY_MOSAIC']);
  });

  it('offers collages only for similar groups of 3 or more', () => {
    const g = (kind: ReviewGroup['kind'], n: number) => ({ kind, category: 'PHOTO', items: Array.from({ length: n }) }) as unknown as ReviewGroup;
    expect(collageEligibleGroups([g('SIMILAR', 2), g('SIMILAR', 3), g('LOW_QUALITY', 4)])).toHaveLength(1);
  });
});
