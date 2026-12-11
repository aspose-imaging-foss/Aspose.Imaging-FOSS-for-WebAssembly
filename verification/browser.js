import { detectFormatInWorker, probeInWorker } from '/imaging-worker.js';
import { detectFormat, probe, detectBlobFormat, probeBlob, detectStreamFormat, probeStream } from '/imaging.js';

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

function chunked(bytes, chunkSize) {
    let position = 0;
    return new ReadableStream({
        pull(controller) {
            if (position === bytes.length) return controller.close();
            const chunk = bytes.subarray(position, position + chunkSize);
            position += chunk.length;
            controller.enqueue(chunk);
        },
    }, { highWaterMark: 0 });
}

async function checkStreamLifetime() {
    // A default reader takes whole chunks. Detection must leave subsequent chunks available.
    let pulls = 0;
    const signature = new Uint8Array(300);
    signature.set([68, 73, 67, 77], 128);
    const source = new ReadableStream({
        pull(controller) {
            if (++pulls === 1) controller.enqueue(signature);
            else {
                controller.enqueue(Uint8Array.of(42));
                controller.close();
            }
        },
    }, { highWaterMark: 0 });
    if (await detectStreamFormat(source) !== 'Dicom' || pulls !== 1 || source.locked)
        throw new Error('Detection read past the signature chunk or retained the reader');
    const reader = source.getReader();
    const tail = await reader.read();
    reader.releaseLock();
    if (tail.done || tail.value[0] !== 42) throw new Error('Unexpected stream remainder');

    for (const read of [detectStreamFormat, probeStream]) {
        const failure = new Error('Interrupted input');
        let produced = false;
        const broken = new ReadableStream({
            pull(controller) {
                if (produced) return controller.error(failure);
                produced = true;
                controller.enqueue(new Uint8Array(read === probeStream ? 150 : 3));
            },
        }, { highWaterMark: 0 });
        let caught;
        try { await read(broken); } catch (error) { caught = error; }
        if (caught !== failure || broken.locked) throw new Error('Stream read error or lock lost');

        const invalid = new ReadableStream({ start(c) { c.enqueue(new Int8Array(2)); c.close(); } });
        caught = undefined;
        try { await read(invalid); } catch (error) { caught = error; }
        if (!(caught instanceof TypeError) || invalid.locked) throw new Error('Invalid stream chunk accepted');

        const locked = chunked(new Uint8Array(1), 1);
        const owner = locked.getReader();
        caught = undefined;
        try { await read(locked); } catch (error) { caught = error; }
        if (!(caught instanceof TypeError) || !locked.locked) throw new Error('Existing reader lock lost');
        owner.releaseLock();
    }
}

async function checkStreamBuffering() {
    // The first TIFF directory straddles a 64 KiB boundary and points back to the second.
    const offset = 2 * 65536 - 1;
    const bytes = new Uint8Array(offset + 18);
    const view = new DataView(bytes.buffer);
    bytes.set([73, 73, 42, 0]);
    view.setUint32(4, offset, true);
    view.setUint16(offset, 1, true);
    view.setUint16(offset + 2, 256, true);
    view.setUint16(offset + 4, 4, true);
    view.setUint32(offset + 6, 1, true);
    view.setUint32(offset + 10, 901, true);
    view.setUint32(offset + 14, 16, true);
    const expected = ['Tiff', 901, null, null, 2];
    checkInfo(probe(bytes), expected, 'TIFF fixture');

    for (const size of [4093, bytes.length]) {
        const scratch = new Uint8Array(size);
        let position = 0;
        const stream = new ReadableStream({
            start(controller) { controller.enqueue(new Uint8Array()); },
            pull(controller) {
                if (position === bytes.length) return controller.close();
                const count = Math.min(size, bytes.length - position);
                scratch.set(bytes.subarray(position, position + count));
                position += count;
                controller.enqueue(scratch.subarray(0, count));
            },
        }, { highWaterMark: 0 });
        checkInfo(await probeStream(stream), expected, 'Forward-only TIFF');
        if (stream.locked || position !== bytes.length) throw new Error('Incomplete TIFF stream');
    }
    checkInfo(await probeStream(new Response(bytes).body), expected, 'Response body');
}

function checkByteViewBounds() {
    // The TIFF directory count fits inside each view. Its width entry is one byte short.
    // Supplying the missing byte must change the result on either side of the copy cutoff.
    for (const length of [65535, 65536, 65537]) {
        const storage = new Uint8Array(length + 32);
        const bytes = storage.subarray(7, 7 + length);
        const view = new DataView(storage.buffer, bytes.byteOffset);
        bytes.set([73, 73, 42, 0]);
        const directory = length - 13;
        view.setUint32(4, directory, true);
        view.setUint16(directory, 1, true);
        view.setUint16(directory + 2, 256, true);
        view.setUint16(directory + 4, 4, true);
        view.setUint32(directory + 6, 1, true);
        view.setUint32(directory + 10, 901, true);
        checkInfo(probe(bytes), ['Tiff', null, null, null, 1], 'Truncated byte view');
        checkInfo(probe(storage.subarray(7, 8 + length)), ['Tiff', 901, null, null, 1], 'Complete byte view');
    }
}

async function expectRejection(promise, reason) {
    try {
        await promise;
    } catch (error) {
        if (error === reason) return;
        throw error;
    }
    throw new Error('Expected worker operation to reject');
}

async function checkPageDuringProbe() {
    // After EOF the worker must walk every TIFF directory. Count page timers in this interval.
    const pages = 32768;
    const bytes = new Uint8Array(8 + pages * 6);
    const view = new DataView(bytes.buffer);
    bytes.set([73, 73, 42, 0, 8, 0, 0, 0]);
    for (let offset = 8; offset + 6 < bytes.length; offset += 6) {
        view.setUint32(offset + 2, offset + 6, true);
    }
    let timer;
    let ticks = 0;
    const stream = new ReadableStream({
        start(c) { c.enqueue(bytes); },
        pull(c) {
            timer = setInterval(() => ticks++, 4);
            c.close();
        },
    }, { highWaterMark: 0 });
    try {
        checkInfo(await probeInWorker(stream), ['Tiff', null, null, null, pages], 'Worker TIFF directories');
        if (!ticks) throw new Error('Page timer stalled while probing TIFF directories');
    } finally {
        clearInterval(timer);
    }
}

async function checkWorker(tiff) {
    const expected = ['Tiff', 800, 600, 16, 1];
    checkInfo(await probeInWorker(tiff), expected, 'Worker file');
    const bytes = Uint8Array.of(255, 71, 73, 70, 56, 57, 97, 32, 0, 24, 0, 0, 0, 0, 255).subarray(1, 14);
    const gif = ['Gif', 32, 24, null, null];
    for (const input of [bytes, new Blob([bytes]), chunked(bytes, 1)]) {
        checkInfo(await probeInWorker(input), gif, 'Worker GIF');
    }
    if (bytes.length !== 13 || await detectFormatInWorker(bytes) !== 'Gif') throw new Error('Worker byte detection');

    const growable = new Uint8Array(new ArrayBuffer(bytes.length, { maxByteLength: 256 }));
    growable.set(bytes);
    checkInfo(await probeInWorker(growable), gif, 'Worker resizable buffer');

    const signature = new Uint8Array(200);
    signature.set([68, 73, 67, 77], 128);
    const detectInput = chunked(signature, 66);
    if (await detectFormatInWorker(detectInput) !== 'Dicom' || detectInput.locked)
        throw new Error('Worker stream detection');
    const tail = detectInput.getReader();
    if ((await tail.read()).value.length !== 66) throw new Error('Worker consumed another signature chunk');
    tail.releaseLock();

    const reason = new Error('Stop this probe');
    const before = new AbortController();
    before.abort(reason);
    let pulls = 0;
    const untouched = new ReadableStream({ pull() { pulls++; } }, { highWaterMark: 0 });
    await expectRejection(probeInWorker(untouched, { signal: before.signal }), reason);
    if (untouched.locked || pulls) throw new Error('Pre-aborted probe touched the source');

    const controller = new AbortController();
    let cancelReason;
    let started;
    const reading = new Promise(resolve => { started = resolve; });
    const stalled = new ReadableStream({
        pull() { started(); },
        cancel(value) { cancelReason = value; },
    }, { highWaterMark: 0 });
    const pending = expectRejection(probeInWorker(stalled, { signal: controller.signal }), reason);
    await reading;
    // The worker has asked for input. A page timer and an independent worker must still run.
    const independent = probeInWorker(bytes);
    await new Promise(resolve => setTimeout(resolve, 10));
    controller.abort(reason);
    await pending;
    if (stalled.locked || cancelReason !== reason) throw new Error('Aborted worker retained the stream');
    checkInfo(await independent, gif, 'Independent worker');

    const broken = new ReadableStream({ pull(c) { c.error(reason); } }, { highWaterMark: 0 });
    await expectRejection(probeInWorker(broken), reason);
    if (broken.locked) throw new Error('Failed worker retained the stream');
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
        const chunkSize = 1 + index % 19;
        const detections = await Promise.all([detectFormat(bytes), detectBlobFormat(blob), detectBlobFormat(file),
            detectStreamFormat(chunked(bytes, chunkSize))]);
        if (detections.some(value => value !== formats[detected])) throw new Error(`Detection at row ${index+1}`);
        const infos = await Promise.all([probe(bytes), probeBlob(blob), probeBlob(file),
            probeStream(chunked(bytes, chunkSize))]);
        for (const info of infos) checkInfo(info, expected, `C# row ${index+1}`);
    }
    await checkReadFailure();
    await checkStreamLifetime();
    await checkStreamBuffering();
    checkByteViewBounds();
    const [tiff, png] = document.querySelector('input').files;
    const largeFiles = await Promise.all([
        checkLargeFile(tiff, ['Tiff', 800, 600, 16, 1], 0xfffffff0),
        checkLargeFile(png, ['Png', 32, 24, 8, 3], 45 + 0xffffffff),
    ]);
    await checkBufferedReads(tiff);
    await checkWorker(tiff);
    await checkPageDuringProbe();
    return { count: rows.length, largeFiles };
}
