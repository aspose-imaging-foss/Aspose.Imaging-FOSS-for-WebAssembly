# Aspose.Imaging FOSS for WebAssembly

A browser ES module for detecting image formats and reading image metadata locally. It builds the original C# parsers from the [pinned Aspose.Imaging.Foss revision](https://github.com/aspose-imaging-foss/Aspose.Imaging.Foss/tree/0f8899ff8372f6fd5b0d374a1c6b532b7c4cf92f) into a .NET WebAssembly browser app. It supports PNG/APNG, JPEG, GIF, BMP, WebP, ICO, TIFF, PSD, EMF, WMF, DICOM, DjVu, AVIF and HEIC.

## Build and run

Use Git and the .NET 10 SDK. Run the following from the checkout root. The C# sources are a Git submodule. The build uses the .NET interpreter and the prebuilt browser runtime supplied by NuGet.

```sh
git submodule update --init
dotnet publish src/Imaging.Wasm.csproj -c Release -o artifacts/release
python3 -m http.server 8000 --bind 127.0.0.1 --directory artifacts/release/wwwroot
```

Open `http://127.0.0.1:8000/` and select an image. To embed the library, serve `imaging.js` alongside its published `_framework/` directory. The web server must serve `.wasm` as `application/wasm`.

## npm package and TypeScript

From the source checkout with its submodule initialized, use Node.js 22 or later, npm and the .NET 10 SDK to build the local archive.

```sh
mkdir -p artifacts
npm pack --pack-destination artifacts
```

In the consuming application, install the archive and copy the packaged browser assets into the static site. The archive includes the WebAssembly runtime and TypeScript declarations for both entry points. Installation from the archive requires no .NET SDK.

```sh
npm install /path/to/aspose-imaging-foss-wasm-0.1.0-dev.0.tgz
mkdir -p public/vendor/imaging
cp -R node_modules/aspose-imaging-foss-wasm/dist/. public/vendor/imaging/
```

For a site served from `public/`, put this import map before the application’s first module script. If the site is mounted under a URL prefix, include that prefix in both URLs. Preserve the layout of `dist/` so that the loader can resolve its worker script and fingerprinted runtime files. Serve the JavaScript files as ES modules and the WASM files as `application/wasm`.

```html
<script type="importmap">
{
  "imports": {
    "aspose-imaging-foss-wasm": "/vendor/imaging/imaging.js",
    "aspose-imaging-foss-wasm/worker": "/vendor/imaging/imaging-worker.js"
  }
}
</script>
```

```ts
import type { ImageInfo } from 'aspose-imaging-foss-wasm';
import { probeInWorker } from 'aspose-imaging-foss-wasm/worker';

export function readImage(file: File, signal?: AbortSignal): Promise<ImageInfo> {
    return probeInWorker(file, { signal });
}
```

Use TypeScript with DOM types and package exports resolution (`NodeNext` or `Bundler`). When using a bundler with the import map above, keep both package specifiers external and copy the same static directory. The root entry point exposes the byte, Blob and stream APIs. The worker entry point loads the runtime inside the worker.

## Byte API

```js
import { detectFormat, probe } from './imaging.js';

const bytes = Uint8Array.of(71, 73, 70, 56, 57, 97, 32, 0, 24, 0, 0, 0, 0);
detectFormat(bytes); // "Gif"
probe(bytes); // { format: "Gif", width: 32, height: 24, bitDepth: null, frameCount: null }
```

The module initializes the runtime during import. Both functions then take a `Uint8Array` and return synchronously. Detection copies up to 132 signature bytes. Probing copies views up to 64 KiB into managed memory in one call. For larger views it reads requested ranges with a 16 KiB cache. Views backed by shared memory retain the single-copy behavior. Format names follow the C# enum, including `"Unknown"`. Each unavailable numeric field is `null`.

## File and Blob API

```js
import { detectBlobFormat, probeBlob } from './imaging.js';

const file = document.querySelector('input[type=file]').files[0];
const format = await detectBlobFormat(file);
const info = await probeBlob(file);
```

Both functions accept a browser `File` or `Blob`, including a sliced Blob. They return promises with the same format name and metadata fields as the byte API. Detection reads up to 132 bytes. Probing reads the signature first, then seeks to the ranges requested by the C# parser. Each probe caches one window of up to 16 KiB. The total read depends on the format and layout of the file. Browser read failures reject the promise. The worker uses the same range reader for the selected file.

## ReadableStream API

```js
import { probeStream } from './imaging.js';

const response = await fetch('/images/document.tiff');
if (!response.ok) throw new Error(`Image request failed (${response.status})`);
const info = await probeStream(response.body);
```

Use `detectStreamFormat(stream)` for the format name or `probeStream(stream)` for all metadata. Both take an unlocked `ReadableStream<Uint8Array>` at its current position. They skip empty chunks, propagate source errors and release their reader on success or failure.

Detection inspects up to 132 bytes and stops at the end of the chunk containing the last signature byte, or at EOF for shorter inputs. It leaves subsequent chunks available. To obtain both format and metadata, call `probeStream()` once and use `info.format`.

Metadata probing reads through EOF and snapshots the input in 64 KiB blocks. The C# parser can then seek across the resulting Blob, including backward references in multipage files. Temporary storage grows with the full input size. If the input is already a File or Blob, `probeBlob()` can read the required ranges directly.

## Web Worker and cancellation

```js
import { probeInWorker } from './imaging-worker.js';

const controller = new AbortController();
const cancel = () => controller.abort();
cancelButton.addEventListener('click', cancel);
try {
    const info = await probeInWorker(file, { signal: controller.signal });
    console.log(info.format, info.width, info.height);
} catch (error) {
    if (!controller.signal.aborted) throw error;
} finally {
    cancelButton.removeEventListener('click', cancel);
}
```

Use `detectFormatInWorker(input, { signal })` for the format name or `probeInWorker(input, { signal })` for metadata. Both return promises and accept a `Uint8Array`, `Blob`, `File` or unlocked `ReadableStream<Uint8Array>`. Omit the options object for calls without cancellation. Deploy `imaging-worker.js` and `probe-worker.js` alongside `imaging.js` and the published `_framework/` directory.

Each call starts a dedicated module worker, loads WebAssembly there and terminates the worker when the operation settles. Concurrent calls can be cancelled independently. Byte input is snapshotted on the calling thread, and Blob and File inputs are read by range in the worker. For streams the worker requests chunks on demand. Format detection releases the reader with subsequent chunks available. Metadata probing buffers through EOF.

A signal that is already aborted rejects the call before it acquires a reader or starts a worker. Aborting an active operation rejects with `signal.reason` and terminates its worker. If the operation owns a stream reader, it also cancels the source with the same reason and releases the lock. The demo uses the worker API and cancels the previous probe when another file is selected.

## Browser verification

The verifier uses Python 3 and Playwright. It defaults to Chromium, preferring a local Chromium or Google Chrome executable. After publishing the app, run the following commands from the checkout root.

```sh
python3 -m venv artifacts/verification-env
artifacts/verification-env/bin/python -m pip install -r verification/requirements.txt
dotnet build verification/reference/Oracle.csproj -c Release
dotnet verification/reference/bin/Release/net10.0/Oracle.dll upstream/tests/Aspose.Imaging.Foss.Tests/TestData > artifacts/reference.tsv
artifacts/verification-env/bin/python verification/check-browser.py artifacts/release/wwwroot artifacts/reference.tsv
```

Select an engine with `--engine chromium`, `--engine firefox` or `--engine webkit`. Use the matching Playwright builds for Firefox and WebKit. Pass `--browser` to override the selected executable. The verifier serves the published assets on loopback, starts a fresh headless browser, and compares detection and every metadata field with the pinned C# implementation across 7,133 cases for each of the four input types. The corpus includes malformed inputs, partial headers, animations, multipage documents and overlapping signatures.

The stream checks split corpus inputs into chunks of 1–19 bytes. Additional cases cover empty chunks, oversized chunks, reused buffers, reader locks and failures after a partial read. A two-page TIFF crosses a 64 KiB block boundary and points backward to its second directory.

Worker checks cover all four input types, abort before startup, abort while waiting for a stream chunk, and independent concurrent probes. The verifier checks that a page timer runs while a worker processes a 32,768-page TIFF, then exercises the demo’s Cancel button and opens another file.

The verifier also creates two sparse files larger than 4 GiB and selects them through a native file input. On a filesystem with sparse-file support they require only a few disk blocks. In Chrome 157 the TIFF directory was found with two reads totaling 174 bytes, and the PNG animation header with two reads totaling 152 bytes. A padded TIFF checks the full 16 KiB window, concurrent probes and a failed directory read.

With .NET SDK 10.0.114 and Chrome 157 on Linux, all 7,133 cases matched. The browser requested ten module and runtime assets totaling 4,590,776 bytes uncompressed. Compressing those assets individually with gzip level 9 gives an estimated 1,749,460 bytes. These figures exclude the test harness, corpus and demo page.

## Release archive verification

Use Node.js, npm and the TypeScript compiler (`tsc`) on PATH. Build the C# reference TSV with the commands above. Install the Playwright browser builds and their host dependencies, then pack the library once. Run each engine against that same archive.

```sh
artifacts/verification-env/bin/python -m playwright install --with-deps chromium firefox webkit
npm pack --pack-destination artifacts
for engine in chromium firefox webkit; do
    artifacts/verification-env/bin/python verification/check-package.py \
        artifacts/aspose-imaging-foss-wasm-0.1.0-dev.0.tgz \
        --engine "$engine" --cases artifacts/reference.tsv || exit 1
done
```

For each engine the verifier installs the archive offline in a temporary application, compiles the consumer in strict TypeScript mode, and calls all eight public functions with the runtime served from a separate directory. The corpus and demo checks then use the installed package’s JavaScript and WASM assets. Omit `--cases` to run only the consumer check.

The release verification matrix for `0.1.0-dev.0` covers Chrome 157 (Chromium), Firefox 159 and Playwright WebKit 27.2 on Linux. Each engine is checked against 7,133 C# cases for each of the four input types, plus the worker, cancellation and large-file checks.

The [browser benchmark](verification/performance/README.md) reports cold startup, transfer size, repeated byte probes and memory alongside the TypeScript port.

## Continuous integration

The [Verify WebAssembly package workflow](.github/workflows/verify-package.yml) runs on pull requests targeting `main`, pushes to `main`, and manual dispatch. The build job packs the module and generates the reference corpus from the pinned C# submodule. It then packs the same revision in a second clean checkout and compares the complete tarballs byte for byte before sending the first one to the browser jobs. Each browser job checks the SHA-256 digests of those two files, installs the archive into a separate TypeScript application, and runs the package and corpus tests.

The build job uploads `package-and-reference` for the three browser jobs. Once all three pass, the final job checks the original digests and copies the same npm archive into a downloadable `verified-package` artifact with its SHA-256 checksum and a `BUILDINFO.txt` recording the source revisions, runner and toolchain versions.

To install that build, download `verified-package` from the Actions run for the desired commit and unzip it. From the extracted directory, verify the archive before installing it in your application.

```sh
sha256sum --check SHA256SUMS
```

To reproduce a package, check out the recorded commit with its submodule in a clean directory and use the recorded .NET SDK, Node.js and npm versions on the same platform. Run `npm pack` from the repository root and compare the tarball’s SHA-256 with the entry in the downloaded `SHA256SUMS`. The package build enables deterministic source paths so that the checkout location does not affect the managed assembly or its runtime fingerprint.

The [stage 9 run](https://github.com/aspose-imaging-foss/Aspose.Imaging-FOSS-for-WebAssembly/actions/runs/48760495945) produced the first `verified-package` artifact.

The [first hosted verification run](https://github.com/aspose-imaging-foss/Aspose.Imaging-FOSS-for-WebAssembly/actions/runs/48754771790) passed the build and all three browser jobs for commit `925437b`.

## Porting stages

| Stage | Deliverable | Acceptance check |
| --- | --- | --- |
| 1 (complete) | Browser byte API and working file-picker demo | Match the native C# corpus in a real browser and measure initial runtime payload. |
| 2 (complete) | Random access to browser File and Blob inputs | Match byte results and verify bounded reads at large offsets. |
| 3 (complete) | Forward-only ReadableStream input | Verify short chunks, EOF, read failures and buffering on multi-page images. |
| 4 (complete) | Web Worker and cancellation | Keep the UI responsive and verify cancellation before and during probing. |
| 5 (complete) | JavaScript package and TypeScript declarations | Install the package in a separate consumer and test runtime asset resolution. |
| 6 (complete) | Size and performance tuning | Measure cold startup, repeat probes and memory alongside the TypeScript port. |
| 7 (complete) | Cross-browser release verification | Run the corpus in Chromium, Firefox and WebKit and verify the distributable package. |
| 8 (complete) | Continuous integration | Build one archive and run the installed-package and C# corpus checks on all three browser engines in CI. |
| 9 (complete) | Verified package artifact | Offer the checksummed npm archive from the same run after all three browser jobs succeed. |
| 10 | Reproducible package builds | Require identical npm archives from two clean checkouts of the same revision and record the build toolchain. |
