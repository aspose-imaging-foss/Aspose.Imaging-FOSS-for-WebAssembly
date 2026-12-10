import { dotnet } from './_framework/dotnet.js';

const runtime = await dotnet.create();
const exports = await runtime.getAssemblyExports('Imaging.Wasm.dll');
const bridge = exports.Imaging.Wasm.BrowserProbe;
const formatNames = bridge.FormatNames();

function checkBytes(bytes) {
    if (!(bytes instanceof Uint8Array)) {
        throw new TypeError('Expected image bytes as a Uint8Array.');
    }
}

export function detectFormat(bytes) {
    checkBytes(bytes);
    // Only the signature window needs to cross the JavaScript/.NET boundary.
    return bridge.DetectFormat(bytes.subarray(0, 132));
}

export function probe(bytes) {
    checkBytes(bytes);
    return unpackInfo(bridge.Probe(bytes));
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
    return bridge.DetectFormat(await readBytes(blob, 0, Math.min(blobLength(blob), 132)));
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
