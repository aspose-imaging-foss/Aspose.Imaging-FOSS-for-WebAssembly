import {
    detectFormat, probe, detectBlobFormat, probeBlob, detectStreamFormat, probeStream,
    type ImageFormat, type ImageInfo,
} from 'aspose-imaging-foss-wasm';
import { detectFormatInWorker, probeInWorker, type WorkerOptions } from 'aspose-imaging-foss-wasm/worker';

export async function verify() {
    const bytes = Uint8Array.of(71, 73, 70, 56, 57, 97, 32, 0, 24, 0, 0, 0, 0);
    const file = new File([bytes], 'image.gif');
    const options: WorkerOptions = { signal: new AbortController().signal };
    const direct: ImageInfo = probe(bytes);
    const formats: ImageFormat[] = [
        detectFormat(bytes), await detectBlobFormat(file), await detectStreamFormat(file.stream()),
        await detectFormatInWorker(bytes, options),
    ];
    const probes: Promise<ImageInfo>[] = [probeBlob(file), probeStream(file.stream()), probeInWorker(file, options)];
    if (!formats.every(format => format === 'Gif')) throw new Error('Unexpected image format');
    for (const info of [direct, ...await Promise.all(probes)]) {
        if (info.format !== 'Gif' || info.width !== 32 || info.height !== 24 ||
            info.bitDepth !== null || info.frameCount !== null) throw new Error('Unexpected GIF metadata');
    }
}

// Compile-only checks for public declarations that would otherwise silently accept any.
function checkTypes(info: ImageInfo) {
    // @ts-expect-error Width is nullable.
    const width: number = info.width;
    // @ts-expect-error A path string is not a worker input.
    probeInWorker('image.gif');
    // @ts-expect-error Byte probes are synchronous.
    const result: Promise<ImageInfo> = probe(new Uint8Array(0));
    // @ts-expect-error The format union is closed.
    const format: ImageFormat = 'JPEG';
}
