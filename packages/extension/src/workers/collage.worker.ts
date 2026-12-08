// Renders collages off the main thread with OffscreenCanvas.
import { collageSize, renderCollage } from '../collage/render';
import type { CollageOptions, CollageSource } from '../collage/types';

export interface CollageJob {
  jobId: number;
  sources: CollageSource[];
  options: CollageOptions;
  /** 1 for export, smaller for a quick preview. */
  scale: number;
  /** Output type; clipboard copies always use PNG. */
  mimeType: 'image/png' | 'image/jpeg';
}
export type CollageResult = { jobId: number; blob: Blob } | { jobId: number; error: string };

// No network from this worker. The extension CSP blocks it too.
self.fetch = () => Promise.reject(new TypeError('PhotoPulse collage worker does not use the network'));

self.onmessage = async (event: MessageEvent<CollageJob>) => {
  const { jobId, sources, options, scale, mimeType } = event.data;
  const bitmaps: ImageBitmap[] = [];
  try {
    for (const s of sources) bitmaps.push(await createImageBitmap(s.image));
    const { width, height } = collageSize(options, scale);
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext('2d')!;
    renderCollage(ctx, width, height, bitmaps.map((bitmap, i) => ({ bitmap, faceBoxes: sources[i].faceBoxes })), options);
    const blob = await canvas.convertToBlob({ type: mimeType, quality: mimeType === 'image/jpeg' ? 0.92 : undefined });
    self.postMessage({ jobId, blob } satisfies CollageResult);
  } catch (err) {
    self.postMessage({ jobId, error: String(err) } satisfies CollageResult);
  } finally {
    bitmaps.forEach((b) => b.close());
  }
};
