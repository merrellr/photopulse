// Main thread side of the collage worker. One worker, created on first use.
import type { CollageJob, CollageResult } from '../workers/collage.worker';
import type { CollageOptions, CollageSource } from './types';

export interface CollageClient {
  render(sources: CollageSource[], options: CollageOptions, scale: number, mimeType: CollageJob['mimeType']): Promise<Blob>;
  dispose(): void;
}

export function createCollageClient(): CollageClient {
  let worker: Worker | null = null;
  let nextJob = 1;
  const pending = new Map<number, { resolve: (b: Blob) => void; reject: (e: Error) => void }>();

  const ensure = () => {
    if (worker) return worker;
    worker = new Worker(new URL('../workers/collage.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (event: MessageEvent<CollageResult>) => {
      const job = pending.get(event.data.jobId);
      if (!job) return;
      pending.delete(event.data.jobId);
      if ('blob' in event.data) job.resolve(event.data.blob);
      else job.reject(new Error(event.data.error));
    };
    return worker;
  };

  return {
    render(sources, options, scale, mimeType) {
      const jobId = nextJob++;
      return new Promise<Blob>((resolve, reject) => {
        pending.set(jobId, { resolve, reject });
        const job: CollageJob = { jobId, sources, options, scale, mimeType };
        ensure().postMessage(job);
      });
    },
    dispose() {
      worker?.terminate();
      worker = null;
    },
  };
}
