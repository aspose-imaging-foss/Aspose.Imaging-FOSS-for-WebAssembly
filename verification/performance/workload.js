// Place the first TIFF directory at the end and the second at the beginning.
// Nonzero view offsets catch accidental reads outside the supplied Uint8Array.
function makeTiff(length) {
    const bytes = new Uint8Array(length + 3).subarray(3);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const directory = length - 42;
    bytes.set([73, 73, 42, 0]);
    view.setUint32(4, directory, true);
    view.setUint16(directory, 3, true);
    for (const [i, value] of [320, 240, 8].entries()) {
        const entry = directory + 2 + 12 * i;
        view.setUint16(entry, 256 + i, true);
        view.setUint16(entry + 2, 4, true);
        view.setUint32(entry + 4, 1, true);
        view.setUint32(entry + 8, value, true);
    }
    view.setUint32(length - 4, 16, true);
    return bytes;
}

function checkedProbe(bytes) {
    const info = probe(bytes);
    if (info.format.toUpperCase() !== 'TIFF' || info.width !== 320 || info.height !== 240 ||
        info.bitDepth !== 8 || info.frameCount !== 2) throw new Error('Unexpected TIFF metadata');
}

const small = makeTiff(256);
async function cold(url) {
    const start = performance.now();
    globalThis.probe = (await import(url)).probe;
    checkedProbe(small);
    return performance.now() - start;
}

function repeat(bytes, count) {
    const start = performance.now();
    for (let i = 0; i < count; i++) checkedProbe(bytes);
    return (performance.now() - start) * 1000 / count;
}
