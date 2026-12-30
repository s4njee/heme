import { again } from '../../../../files';
import type { Jobs, Reply, Request } from './worker';
import address from './worker?worker&url';

interface Waiting {
  resolve(result: unknown): void;
  reject(error: Error): void;
}

/** The program that does the work couldn’t be loaded. */
class NotStarted extends Error {}

let worker: Worker | null = null;
let last = 0;
const waiting = new Map<number, Waiting>();

/** Compute something in the background, so that the page keeps responding (E3-S3). */
export async function compute<K extends keyof Jobs>(
  kind: K,
  job: Jobs[K]['job'],
): Promise<Jobs[K]['result']> {
  try {
    return await ask(kind, job);
  } catch (error) {
    if (!(error instanceof NotStarted)) throw error;
    return again(() => ask(kind, job), [new URL(address, location.href).href]);
  }
}

function ask<K extends keyof Jobs>(kind: K, job: Jobs[K]['job']): Promise<Jobs[K]['result']> {
  worker ??= start();
  const request = { number: ++last, kind, job } as Request;
  return new Promise((resolve, reject) => {
    waiting.set(request.number, { resolve: resolve as (result: unknown) => void, reject });
    worker!.postMessage(request);
  });
}

function start(): Worker {
  const started = new Worker(address, { type: 'module' });
  let answered = false;
  started.onmessage = ({ data }: MessageEvent<Reply>) => {
    answered = true;
    const request = waiting.get(data.number);
    waiting.delete(data.number);
    if ('result' in data) request?.resolve(data.result);
    else request?.reject(new Error(data.error));
  };
  started.onerror = (event) => {
    // It ran out of memory or never started. The next job gets a new one.
    started.terminate();
    worker = null;
    // A program that is missing gives an event without a message.
    const error =
      answered || event.message
        ? new Error(event.message || 'The computation stopped.')
        : new NotStarted('The computation didn’t start.');
    for (const request of waiting.values()) request.reject(error);
    waiting.clear();
  };
  return started;
}
