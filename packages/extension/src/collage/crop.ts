// Face safe focal crop: choose the source rectangle to draw into a cell so faces stay
// whole and near the visual center. Pure math, no canvas, so it is easy to test.
import type { FaceBox, Rect } from './types';

/** Padding around the faces, as a share of the face union size. */
export const FACE_PADDING = 0.2;
/** With no faces, keep the crop a little above center, where subjects usually are. */
export const NO_FACE_VERTICAL_BIAS = 0.4;

export interface FocalCrop extends Rect {
  /** True when every detected face lies fully inside the crop. */
  facesInside: boolean;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

function union(boxes: Rect[]): Rect {
  const x1 = Math.min(...boxes.map((b) => b.x));
  const y1 = Math.min(...boxes.map((b) => b.y));
  const x2 = Math.max(...boxes.map((b) => b.x + b.w));
  const y2 = Math.max(...boxes.map((b) => b.y + b.h));
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}

const inside = (inner: Rect, outer: Rect) =>
  inner.x >= outer.x - 0.5 && inner.y >= outer.y - 0.5 && inner.x + inner.w <= outer.x + outer.w + 0.5 && inner.y + inner.h <= outer.y + outer.h + 0.5;

/** Places a span of length `size` within [0, max] so it covers [lo, hi] when possible, centered on `center`. */
function place(size: number, max: number, center: number, lo: number, hi: number): number {
  let start = center - size / 2;
  if (hi - lo <= size) start = clamp(start, hi - size, lo); // keep the faces inside
  return clamp(start, 0, max - size);
}

/**
 * The largest crop with the target aspect ratio (width / height) that fits the image,
 * positioned to keep faces whole and centered. Face boxes are normalized to the image.
 */
export function focalCrop(imgW: number, imgH: number, targetAspect: number, faceBoxes: FaceBox[]): FocalCrop {
  const imageAspect = imgW / imgH;
  const w = imageAspect > targetAspect ? imgH * targetAspect : imgW;
  const h = imageAspect > targetAspect ? imgH : imgW / targetAspect;

  const faces = faceBoxes
    .filter((b) => b.w > 0 && b.h > 0)
    .map((b) => ({ x: b.x * imgW, y: b.y * imgH, w: b.w * imgW, h: b.h * imgH }));

  if (!faces.length) {
    return { x: (imgW - w) / 2, y: (imgH - h) * NO_FACE_VERTICAL_BIAS, w, h, facesInside: true };
  }

  const all = union(faces);
  // If all faces cannot fit, keep the largest face whole instead.
  const target = all.w <= w && all.h <= h ? all : faces.reduce((a, b) => (b.w * b.h > a.w * a.h ? b : a));
  const padX = target.w * FACE_PADDING;
  const padY = target.h * FACE_PADDING;
  const lo = { x: target.x - padX, y: target.y - padY };
  const hi = { x: target.x + target.w + padX, y: target.y + target.h + padY };
  const loX = hi.x - lo.x <= w ? lo.x : target.x;
  const hiX = hi.x - lo.x <= w ? hi.x : target.x + target.w;
  const loY = hi.y - lo.y <= h ? lo.y : target.y;
  const hiY = hi.y - lo.y <= h ? hi.y : target.y + target.h;

  const x = place(w, imgW, target.x + target.w / 2, loX, hiX);
  const y = place(h, imgH, target.y + target.h / 2, loY, hiY);
  const crop = { x, y, w, h };
  return { ...crop, facesInside: faces.every((f) => inside(f, crop)) };
}
