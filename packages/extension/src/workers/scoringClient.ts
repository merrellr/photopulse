// Runs a small pool of scoring workers. Pool size comes from the throttle profile.
import type { ItemMetrics } from '../shared/types';
import type { WorkerRequest, WorkerResponse } from './protocol';

export const MEDIAPIPE_WASM_PATH = 'mediapipe/wasm';
export const FACE_MODEL_PATH = 'models/face_landmarker.task';

interface PooledWorker {
  worker: Worker;
  ready: Promise<boolean>;
  busy: boolean;
}

export interface ScoringClient {
  score(id: string, image: Blob): Promise<ItemMetrics>;
  resize(concurrency: number): void;
  faceModelAvailable(): Promise<boolean>;
  dispose(): void;
}

export function createScoringClient(concurrency: number): ScoringClient {
  const pool: PooledWorker[] = [];
  const pending = new Map<number, { resolve: (m: ItemMetrics) => void; reject: (e: Error) => void }>();
  const waiting: (() => void)[] = [];
  let nextJob = 1;

  function spawn(): PooledWorker {
    const worker = new Worker(new URL('./scoring.worker.ts', import.meta.url), { type: 'module' });
    let markReady!: (ok: boolean) => void;
    const ready = new Promise<boolean>((r) => (markReady = r));
    worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
      const msg = event.data;
      if (msg.type === 'READY') return markReady(msg.faceModelLoaded);
      const job = pending.get(msg.jobId);
      if (!job) return;
      pending.delete(msg.jobId);
      if (msg.type === 'SCORED') job.resolve(msg.metrics);
      else job.reject(new Error(msg.detail));
    };
    const init: WorkerRequest = {
      type: 'INIT',
      wasmBaseUrl: chrome.runtime.getURL(MEDIAPIPE_WASM_PATH),
      faceModelUrl: chrome.runtime.getURL(FACE_MODEL_PATH),
    };
    worker.postMessage(init);
    return { worker, ready, busy: false };
  }

  function resize(n: number) {
    while (pool.length < n) pool.push(spawn());
    while (pool.length > n) {
      const idle = pool.findIndex((p) => !p.busy);
      if (idle < 0) break;
      pool.splice(idle, 1)[0].worker.terminate();
    }
  }
  resize(Math.max(1, concurrency));

  async function acquire(): Promise<PooledWorker> {
    for (;;) {
      const free = pool.find((p) => !p.busy);
      if (free) {
        free.busy = true;
        return free;
      }
      await new Promise<void>((r) => waiting.push(r));
    }
  }

  return {
    async score(id, image) {
      const slot = await acquire();
      try {
        await slot.ready;
        const jobId = nextJob++;
        return await new Promise<ItemMetrics>((resolve, reject) => {
          pending.set(jobId, { resolve, reject });
          const msg: WorkerRequest = { type: 'SCORE', jobId, id, image };
          slot.worker.postMessage(msg);
        });
      } finally {
        slot.busy = false;
        waiting.shift()?.();
      }
    },
    resize: (n) => resize(Math.max(1, n)),
    faceModelAvailable: () => pool[0]?.ready ?? Promise.resolve(false),
    dispose() {
      pool.splice(0).forEach((p) => p.worker.terminate());
    },
  };
}
