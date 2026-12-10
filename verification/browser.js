import { detectFormat, probe, detectBlobFormat, probeBlob } from '/imaging.js';

const formats = ['Unknown', 'Png', 'Jpeg', 'Gif', 'Bmp', 'WebP', 'Ico', 'Tiff',
    'Psd', 'Emf', 'Wmf', 'Dicom', 'DjVu', 'Avif', 'Heic'];

function checkInfo(info, expected, label) {
    const actual = [info.format, info.width, info.height, info.bitDepth, info.frameCount];
    if (!actual.every((value, i) => value === expected[i])) {
        throw new Error(`${label}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(info)}`);
    }
}

async function checkLargeFile(file, expected, lastMetadataOffset) {
    const reads = [];
    const slice = file.slice.bind(file);
    file.arrayBuffer = () => { throw new Error('Attempted a whole-file read'); };
    file.slice = (start, end) => {
        if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end <= start
            || end > file.size || end - start > 16 * 1024) throw new Error('Invalid slice range');
        reads.push([start, end]);
        return slice(start, end);
    };
    if (await detectBlobFormat(file) !== expected[0] || reads.length !== 1
        || reads[0][0] !== 0 || reads[0][1] !== 132) throw new Error('Detection overread the signature');

    reads.length = 0;
    checkInfo(await probeBlob(file), expected, file.name);
    const total = reads.reduce((sum, [start, end]) => sum + end - start, 0);
    if (file.size <= 2 ** 32 || !reads.some(([start]) => start === lastMetadataOffset)
        || total > 256) throw new Error(`Unexpected probe ranges: ${JSON.stringify(reads)}`);
    return `${file.name}: ${file.size} bytes, read ${total} bytes in ${reads.length} slices`;
}

async function checkBufferedReads(tiff) {
    const padded = new Blob([tiff, new Uint8Array(65536)]);
    const slice = padded.slice.bind(padded);
    const reads = [];
    padded.slice = (start, end) => {
        reads.push([start, end - start]);
        return slice(start, end);
    };
    const expected = ['Tiff', 800, 600, 16, 1];
    const results = await Promise.all([probeBlob(padded), probeBlob(padded)]);
    for (const result of results) checkInfo(result, expected, 'Concurrent TIFF probe');
    const at = (offset, count) => reads.filter(([s, n]) => s === offset && n === count).length;
    if (reads.length !== 4 || at(0, 132) !== 2 || at(0xfffffff0, 16384) !== 2)
        throw new Error(`Unexpected buffered reads: ${JSON.stringify(reads)}`);

    const failure = new DOMException('Directory read failed', 'NotReadableError');
    padded.slice = (start, end) => start === 0 ? slice(start, end)
        : { arrayBuffer: async () => { throw failure; } };
    try {
        await probeBlob(padded);
    } catch (error) {
        if (error === failure) return;
        throw error;
    }
    throw new Error('Expected TIFF directory read error');
}

async function checkReadFailure() {
    const failure = new DOMException('Fixture read failure', 'NotReadableError');
    const bad = new Blob(['GIF89a']);
    bad.slice = () => ({ arrayBuffer: async () => { throw failure; } });
    for (const read of [detectBlobFormat, probeBlob]) {
        try {
            await read(bad);
        } catch (error) {
            if (error === failure) continue;
            throw error;
        }
        throw new Error('Expected Blob read error');
    }
}

export async function verify() {
    const response = await fetch('/cases.tsv');
    if (!response.ok) throw new Error('Could not load the C# corpus');
    const rows = (await response.text()).trimEnd().split(/\r?\n/);
    if (rows.length !== 7133) throw new Error('Incomplete C# corpus');
    for (const [index, row] of rows.entries()) {
        const [hex, ...fields] = row.split('\t');
        const [detected, format, ...values] = fields.map(Number);
        const expected = [formats[format], ...values.map(value => value < 0 ? null : value)];
        const backing = new Uint8Array(2 + hex.length / 2).fill(255);
        const bytes = backing.subarray(1, backing.length - 1);
        for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(hex.slice(2*i, 2*i+2), 16);
        const blob = new Blob([backing]).slice(1, -1);
        const file = new File([blob], 'sample.dat');
        const detections = await Promise.all([detectFormat(bytes), detectBlobFormat(blob), detectBlobFormat(file)]);
        if (detections.some(value => value !== formats[detected])) throw new Error(`Detection at row ${index+1}`);
        const infos = await Promise.all([probe(bytes), probeBlob(blob), probeBlob(file)]);
        for (const info of infos) checkInfo(info, expected, `C# row ${index+1}`);
    }
    await checkReadFailure();
    const [tiff, png] = document.querySelector('input').files;
    const largeFiles = await Promise.all([
        checkLargeFile(tiff, ['Tiff', 800, 600, 16, 1], 0xfffffff0),
        checkLargeFile(png, ['Png', 32, 24, 8, 3], 45 + 0xffffffff),
    ]);
    await checkBufferedReads(tiff);
    return { count: rows.length, largeFiles };
}
