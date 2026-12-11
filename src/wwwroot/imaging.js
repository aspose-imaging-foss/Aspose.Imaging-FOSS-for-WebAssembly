import { dotnet } from './_framework/dotnet.js';

const runtime = await dotnet.create();
const exports = await runtime.getAssemblyExports('Imaging.Wasm.dll');
const bridge = exports.Imaging.Wasm.BrowserProbe;
const formatNames = bridge.FormatNames();
const signatureSize = 132;

function checkBytes(bytes) {
    if (!(bytes instanceof Uint8Array)) {
        throw new TypeError('Expected image bytes as a Uint8Array.');
    }
}

export function detectFormat(bytes) {
    checkBytes(bytes);
    // Only the signature window needs to cross the JavaScript/.NET boundary.
    return bridge.DetectFormat(bytes.subarray(0, signatureSize));
}

export function probe(bytes) {
    checkBytes(bytes);
    // Small views cross the bridge once. Large views stay in JS and supply requested ranges.
    if (bytes.length <= 64 * 1024 || Object.prototype.toString.call(bytes.buffer) === '[object SharedArrayBuffer]') {
        return unpackInfo(bridge.Probe(bytes));
    }
    return unpackInfo(bridge.ProbeView({ bytes }, bytes.length));
}

function unpackInfo([format, width, height, bitDepth, frameCount]) {
    return {
        format: formatNames[format],
        width: width < 0 ? null : width,
        height: height < 0 ? null : height,
        bitDepth: bitDepth < 0 ? null : bitDepth,
        frameCount: frameCount < 0 ? null : frameCount,
    };
}

function blobLength(blob) {
    // The native size getter also recognizes Blobs and Files from other realms.
    const size = Object.getOwnPropertyDescriptor(Blob.prototype, 'size').get.call(blob);
    if (!Number.isSafeInteger(size) || size < 0) throw new RangeError('Invalid Blob size.');
    return size;
}

async function readBytes(blob, offset, count) {
    const bytes = new Uint8Array(await blob.slice(offset, offset + count).arrayBuffer());
    if (bytes.length !== count) throw new Error('Incomplete Blob range.');
    return bytes;
}

runtime.setModuleImports('imaging.blob', {
    unpackInfo,
    readView(source, offset, count) {
        const bytes = source.bytes;
        return new Uint8Array(bytes.buffer, bytes.byteOffset + offset, count);
    },
    async readRange(source, offset, count) {
        try {
            return { bytes: await readBytes(source.blob, offset, count) };
        } catch (error) {
            source.error = error;
            throw error;
        }
    },
});

export async function detectBlobFormat(blob) {
    return bridge.DetectFormat(await readBytes(blob, 0, Math.min(blobLength(blob), signatureSize)));
}

export async function probeBlob(blob) {
    const length = blobLength(blob);
    // Each invocation owns a distinct interop handle, including probes of the same File.
    const source = { blob };
    try {
        return await bridge.ProbeBlob(source, length);
    } catch (error) {
        throw source.error ?? error;
    }
}

async function* streamChunks(stream) {
    const reader = ReadableStream.prototype.getReader.call(stream);
    try {
        while (true) {
            const { done, value } = await reader.read();
            if (done) return;
            // ArrayBuffer.isView also accepts chunks produced in a different window.
            if (!ArrayBuffer.isView(value) || Object.prototype.toString.call(value) !== '[object Uint8Array]') {
                throw new TypeError('Expected a stream of Uint8Array chunks.');
            }
            if (value.length) yield value;
        }
    } finally {
        reader.releaseLock();
    }
}

export async function detectStreamFormat(stream) {
    const signature = new Uint8Array(signatureSize);
    let used = 0;
    for await (const chunk of streamChunks(stream)) {
        const count = Math.min(chunk.length, signature.length - used);
        signature.set(chunk.subarray(0, count), used);
        used += count;
        if (used === signature.length) break;
    }
    return detectFormat(signature.subarray(0, used));
}

export async function probeStream(stream) {
    // Keep a stable snapshot even when a producer reuses its chunk buffers.
    // Group tiny chunks so the number of Blob parts scales with bytes, not chunks.
    const block = new Uint8Array(64 * 1024);
    const parts = [];
    let used = 0;
    for await (const chunk of streamChunks(stream)) {
        let offset = 0;
        while (offset < chunk.length) {
            const count = Math.min(chunk.length - offset, block.length - used);
            block.set(chunk.subarray(offset, offset + count), used);
            offset += count;
            used += count;
            if (used === block.length) {
                parts.push(new Blob([block]));
                used = 0;
            }
        }
    }
    if (used) parts.push(block.subarray(0, used));
    return probeBlob(new Blob(parts));
}
