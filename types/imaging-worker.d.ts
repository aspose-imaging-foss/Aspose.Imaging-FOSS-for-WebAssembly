import type { ImageFormat, ImageInfo } from './imaging.js';

export type WorkerInput = Uint8Array | Blob | ReadableStream<Uint8Array>;
export interface WorkerOptions {
    signal?: AbortSignal;
}

export function detectFormatInWorker(input: WorkerInput, options?: WorkerOptions): Promise<ImageFormat>;
export function probeInWorker(input: WorkerInput, options?: WorkerOptions): Promise<ImageInfo>;
