// Draws a collage onto any 2D canvas context (OffscreenCanvas in the worker).
import { focalCrop } from './crop';
import { LAYOUT_SPECS, layoutCells } from './layouts';
import type { CollageOptions, FaceBox } from './types';

type Ctx2D = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;

export interface DrawableImage {
  bitmap: ImageBitmap;
  faceBoxes: FaceBox[];
}

export const BORDER_RATIO = 0.012;
const BORDER_COLOR = '#ffffff';
const BORDERLESS_BACKGROUND = '#111111';

export function collageSize(options: Pick<CollageOptions, 'layout'>, scale = 1) {
  const spec = LAYOUT_SPECS[options.layout];
  return { width: Math.round(spec.width * scale), height: Math.round(spec.height * scale) };
}

export function renderCollage(ctx: Ctx2D, width: number, height: number, images: DrawableImage[], options: CollageOptions) {
  const gap = options.border ? Math.round(Math.min(width, height) * BORDER_RATIO * 2) : 0;
  ctx.fillStyle = options.border ? BORDER_COLOR : BORDERLESS_BACKGROUND;
  ctx.fillRect(0, 0, width, height);

  const cells = layoutCells(options.layout, images.length, width, height, gap);
  cells.forEach((cell, i) => {
    const { bitmap, faceBoxes } = images[i];
    const crop = focalCrop(bitmap.width, bitmap.height, cell.w / cell.h, faceBoxes);
    ctx.drawImage(bitmap, crop.x, crop.y, crop.w, crop.h, cell.x, cell.y, cell.w, cell.h);
  });

  // The date sits inside the lead photo's bottom left corner, sized to that photo.
  const lead = cells[0];
  if (options.showDate && options.dateText && lead) {
    const size = Math.max(10, Math.round(Math.min(lead.w, lead.h) * 0.06));
    ctx.font = `600 ${size}px system-ui, "Segoe UI", Roboto, sans-serif`;
    const padX = size * 0.7;
    const padY = size * 0.45;
    const boxW = Math.min(lead.w - size, ctx.measureText(options.dateText).width + padX * 2);
    const boxH = size + padY * 2;
    const x = lead.x + size * 0.6;
    const y = lead.y + lead.h - size * 0.6 - boxH;
    ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
    ctx.beginPath();
    ctx.roundRect(x, y, boxW, boxH, boxH / 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.textBaseline = 'middle';
    ctx.fillText(options.dateText, x + padX, y + boxH / 2, boxW - padX * 2);
  }
}
