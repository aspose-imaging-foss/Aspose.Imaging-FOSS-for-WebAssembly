// This entry point runs on the page and loads the WASM runtime only in the worker.
export function detectFormatInWorker(input, options) {
    return run('detect', input, options);
}

export function probeInWorker(input, options) {
    return run('probe', input, options);
}

async function run(operation, input, { signal } = {}) {
    signal?.throwIfAborted();
    let reader;
    let worker;
    let onAbort;
    try {
        let blob;
        if (typeof input?.getReader === 'function') {
            reader = ReadableStream.prototype.getReader.call(input);
        } else if (ArrayBuffer.isView(input) && Object.prototype.toString.call(input) === '[object Uint8Array]') {
            const bytes = operation === 'detect' ? input.subarray(0, 132) : input;
            // Blob parts require fixed, unshared storage.
            const buffer = bytes.buffer;
            const needsCopy = buffer.resizable || Object.prototype.toString.call(buffer) === '[object SharedArrayBuffer]';
            blob = new Blob([needsCopy ? new Uint8Array(bytes) : bytes]);
        } else {
            // A native slice validates the input, including Files from another window.
            blob = Blob.prototype.slice.call(input);
        }

        worker = new Worker(new URL('./probe-worker.js', import.meta.url), { type: 'module' });
        return await new Promise((resolve, reject) => {
            onAbort = () => {
                reject(signal.reason);
                if (reader) reader.cancel(signal.reason).catch(() => {});
            };
            signal?.addEventListener('abort', onAbort, { once: true });
            if (signal?.aborted) return onAbort();
            worker.onerror = event => reject(new Error(event.message || 'Image worker failed to start.'));
            worker.onmessageerror = () => reject(new Error('Unreadable image worker reply.'));
            worker.onmessage = async ({ data }) => {
                try {
                    if (data.type === 'result') return resolve(data.value);
                    if (data.type === 'error') return reject(data.error);
                    if (data.type !== 'read' || !reader) throw new Error('Unexpected image worker reply.');

                    // Pull on demand so signature detection leaves subsequent chunks available.
                    const { value, done } = await reader.read();
                    if (signal?.aborted) return;
                    if (done) return worker.postMessage({ done });
                    if (!ArrayBuffer.isView(value) || Object.prototype.toString.call(value) !== '[object Uint8Array]') {
                        throw new TypeError('Expected a stream of Uint8Array chunks.');
                    }
                    const bytes = new Uint8Array(operation === 'detect' ? value.subarray(0, 132) : value);
                    worker.postMessage({ value: bytes }, [bytes.buffer]);
                } catch (error) {
                    reject(error);
                }
            };
            worker.postMessage({ operation, blob });
        });
    } finally {
        if (onAbort) signal?.removeEventListener('abort', onAbort);
        worker?.terminate();
        reader?.releaseLock();
    }
}
