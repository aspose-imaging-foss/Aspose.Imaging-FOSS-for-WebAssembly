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
    const [format, width, height, bitDepth, frameCount] = bridge.Probe(bytes);
    return {
        format: formatNames[format],
        width: width < 0 ? null : width,
        height: height < 0 ? null : height,
        bitDepth: bitDepth < 0 ? null : bitDepth,
        frameCount: frameCount < 0 ? null : frameCount,
    };
}
