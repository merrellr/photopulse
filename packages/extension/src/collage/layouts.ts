// Pure layout math for the four collage styles. Cells are in output pixels.
import type { CollageLayout, Rect } from './types';

export const COLLAGE_LAYOUTS: CollageLayout[] = ['BURST_GRID', 'HERO_SPOTLIGHT', 'MOMENT_STRIP', 'STORY_MOSAIC'];

/** Groups smaller than this never get a collage. */
export const COLLAGE_MIN_PHOTOS = 3;

export const LAYOUT_SPECS: Record<CollageLayout, { width: number; height: number; maxImages: number }> = {
  BURST_GRID: { width: 2048, height: 2048, maxImages: 9 },
  HERO_SPOTLIGHT: { width: 2048, height: 1366, maxImages: 5 },
  MOMENT_STRIP: { width: 2400, height: 900, maxImages: 5 },
  STORY_MOSAIC: { width: 2048, height: 1536, maxImages: 7 },
};

/** Picks a layout that suits the number of photos. */
export function autoLayout(count: number): CollageLayout {
  if (count <= 3) return 'HERO_SPOTLIGHT';
  if (count === 4) return 'BURST_GRID';
  if (count === 5) return 'MOMENT_STRIP';
  return 'STORY_MOSAIC';
}

function grid(area: Rect, n: number): Rect[] {
  const cols = Math.ceil(Math.sqrt(n));
  const rows = Math.ceil(n / cols);
  const cw = area.w / cols;
  const ch = area.h / rows;
  const cells: Rect[] = [];
  for (let r = 0; r < rows; r++) {
    const inRow = Math.min(cols, n - r * cols);
    // Center a short last row.
    const offset = ((cols - inRow) * cw) / 2;
    for (let c = 0; c < inRow; c++) cells.push({ x: area.x + offset + c * cw, y: area.y + r * ch, w: cw, h: ch });
  }
  return cells;
}

function hero(area: Rect, n: number): Rect[] {
  if (n === 1) return [area];
  const heroW = area.w * (2 / 3);
  const side = n - 1;
  const cells: Rect[] = [{ x: area.x, y: area.y, w: heroW, h: area.h }];
  for (let i = 0; i < side; i++) cells.push({ x: area.x + heroW, y: area.y + (i * area.h) / side, w: area.w - heroW, h: area.h / side });
  return cells;
}

function strip(area: Rect, n: number): Rect[] {
  return Array.from({ length: n }, (_, i) => ({ x: area.x + (i * area.w) / n, y: area.y, w: area.w / n, h: area.h }));
}

/** Spiral mosaic: each step gives the next photo 60% of what is left, alternating direction. */
function mosaic(area: Rect, n: number): Rect[] {
  const cells: Rect[] = [];
  let rest = area;
  for (let i = 0; i < n; i++) {
    if (i === n - 1) {
      cells.push(rest);
      break;
    }
    const share = 0.6;
    if (rest.w >= rest.h) {
      const w = rest.w * share;
      const leftSide = i % 4 < 2;
      cells.push({ x: leftSide ? rest.x : rest.x + rest.w - w, y: rest.y, w, h: rest.h });
      rest = { x: leftSide ? rest.x + w : rest.x, y: rest.y, w: rest.w - w, h: rest.h };
    } else {
      const h = rest.h * share;
      const top = i % 4 < 2;
      cells.push({ x: rest.x, y: top ? rest.y : rest.y + rest.h - h, w: rest.w, h });
      rest = { x: rest.x, y: top ? rest.y + h : rest.y, w: rest.w, h: rest.h - h };
    }
  }
  return cells;
}

/**
 * Cells for a layout. `gap` is the border width in pixels: it pads the canvas edge and
 * separates cells. Use 0 for a borderless collage.
 */
export function layoutCells(layout: CollageLayout, count: number, width: number, height: number, gap: number): Rect[] {
  const n = Math.max(1, Math.min(count, LAYOUT_SPECS[layout].maxImages));
  const area = { x: gap / 2, y: gap / 2, w: width - gap, h: height - gap };
  const raw =
    layout === 'BURST_GRID' ? grid(area, n)
    : layout === 'HERO_SPOTLIGHT' ? hero(area, n)
    : layout === 'MOMENT_STRIP' ? strip(area, n)
    : mosaic(area, n);
  const inset = gap / 2;
  return raw.map((r) => ({ x: r.x + inset, y: r.y + inset, w: Math.max(1, r.w - gap), h: Math.max(1, r.h - gap) }));
}
