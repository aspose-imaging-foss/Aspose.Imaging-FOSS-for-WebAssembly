export type ImageFormat =
    | 'Unknown' | 'Png' | 'Jpeg' | 'Gif' | 'Bmp' | 'WebP' | 'Ico' | 'Tiff'
    | 'Psd' | 'Emf' | 'Wmf' | 'Dicom' | 'DjVu' | 'Avif' | 'Heic';

export interface ImageInfo {
    format: ImageFormat;
    width: number | null;
    height: number | null;
    bitDepth: number | null;
    frameCount: number | null;
}

export function detectFormat(bytes: Uint8Array): ImageFormat;
export function probe(bytes: Uint8Array): ImageInfo;
export function detectBlobFormat(blob: Blob): Promise<ImageFormat>;
export function probeBlob(blob: Blob): Promise<ImageInfo>;
export function detectStreamFormat(stream: ReadableStream<Uint8Array>): Promise<ImageFormat>;
export function probeStream(stream: ReadableStream<Uint8Array>): Promise<ImageInfo>;
