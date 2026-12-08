// Background Web Worker: decodes thumbnails and scores blur, faces and eye openness,
// so the dashboard and the Google Photos tab stay smooth.
// MediaPipe WASM and the model are bundled in the extension; their chrome.runtime.getURL
// addresses arrive in the INIT message (extension APIs are not available inside workers).
import { FaceLandmarker, FilesetResolver } from '@mediapipe/tasks-vision';
import type { ItemMetrics } from '../shared/types';
import { dHashFromGray9x8, laplacianVariance, toGray } from './imageMath';
import type { WorkerRequest, WorkerResponse } from './protocol';

const BLUR_EDGE = 256;

// Zero network rule: MediaPipe posts usage telemetry to a Google logging endpoint.
// The extension CSP (connect-src) already blocks it; this guard makes the worker refuse
// any fetch that is not for a bundled extension file, so nothing leaves the device.
const nativeFetch = self.fetch.bind(self);
self.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(input instanceof Request ? input.url : String(input), self.location.href);
  if (url.origin !== self.location.origin) {
    return Promise.reject(new TypeError(`PhotoPulse blocked a network request to ${url.origin}`));
  }
  return nativeFetch(input, init);
};
let faceLandmarker: FaceLandmarker | null = null;

const post = (msg: WorkerResponse) => self.postMessage(msg);

async function init(wasmBaseUrl: string, faceModelUrl: string) {
  try {
    // useModule: load the ES module build of the WASM loader (we run as a module worker).
    const fileset = await FilesetResolver.forVisionTasks(wasmBaseUrl, true);
    faceLandmarker = await FaceLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: faceModelUrl, delegate: 'CPU' },
      runningMode: 'IMAGE',
      numFaces: 6,
      outputFaceBlendshapes: true,
    });
    post({ type: 'READY', faceModelLoaded: true });
  } catch (err) {
    // Blur and duplicate scoring still work without faces.
    faceLandmarker = null;
    post({ type: 'READY', faceModelLoaded: false, detail: String(err) });
  }
}

function pixels(bitmap: ImageBitmap, width: number, height: number) {
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(bitmap, 0, 0, width, height);
  return ctx.getImageData(0, 0, width, height).data;
}

function faceMetrics(bitmap: ImageBitmap): Pick<ItemMetrics, 'faceCount' | 'eyesOpen' | 'faceBoxes'> {
  if (!faceLandmarker) return { faceCount: 0, eyesOpen: null, faceBoxes: [] };
  const result = faceLandmarker.detect(bitmap);
  const faceBoxes = result.faceLandmarks.map((points) => {
    const xs = points.map((p) => p.x);
    const ys = points.map((p) => p.y);
    const x = Math.max(0, Math.min(...xs));
    const y = Math.max(0, Math.min(...ys));
    return { x, y, w: Math.min(1, Math.max(...xs)) - x, h: Math.min(1, Math.max(...ys)) - y };
  });
  // Eye openness per face is 1 minus the stronger blink score. The photo scores its worst face.
  const openness = result.faceBlendshapes.map((shapes) => {
    const score = (name: string) => shapes.categories.find((c) => c.categoryName === name)?.score ?? 0;
    return 1 - Math.max(score('eyeBlinkLeft'), score('eyeBlinkRight'));
  });
  return {
    faceCount: faceBoxes.length,
    eyesOpen: openness.length ? Math.min(...openness) : null,
    faceBoxes,
  };
}

async function score(image: Blob): Promise<ItemMetrics> {
  const bitmap = await createImageBitmap(image);
  try {
    const scale = Math.min(1, BLUR_EDGE / Math.max(bitmap.width, bitmap.height));
    const w = Math.max(3, Math.round(bitmap.width * scale));
    const h = Math.max(3, Math.round(bitmap.height * scale));
    const sharpness = laplacianVariance(toGray(pixels(bitmap, w, h), w, h), w, h);
    const dHash = dHashFromGray9x8(toGray(pixels(bitmap, 9, 8), 9, 8));
    return { sharpness, dHash, width: bitmap.width, height: bitmap.height, ...faceMetrics(bitmap), faceModelUsed: !!faceLandmarker };
  } finally {
    bitmap.close();
  }
}

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const msg = event.data;
  if (msg.type === 'INIT') return init(msg.wasmBaseUrl, msg.faceModelUrl);
  try {
    post({ type: 'SCORED', jobId: msg.jobId, id: msg.id, metrics: await score(msg.image) });
  } catch (err) {
    post({ type: 'FAILED', jobId: msg.jobId, id: msg.id, detail: String(err) });
  }
};
