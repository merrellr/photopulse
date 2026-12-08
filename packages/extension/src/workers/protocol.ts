import type { ItemMetrics } from '../shared/types';

export interface WorkerInit {
  type: 'INIT';
  /** chrome.runtime.getURL of the bundled MediaPipe WASM folder. */
  wasmBaseUrl: string;
  /** chrome.runtime.getURL of the bundled face landmarker model. */
  faceModelUrl: string;
}
export interface WorkerScore {
  type: 'SCORE';
  jobId: number;
  id: string;
  image: Blob;
}
export type WorkerRequest = WorkerInit | WorkerScore;

export type WorkerResponse =
  | { type: 'READY'; faceModelLoaded: boolean; detail?: string }
  | { type: 'SCORED'; jobId: number; id: string; metrics: ItemMetrics }
  | { type: 'FAILED'; jobId: number; id: string; detail: string };
