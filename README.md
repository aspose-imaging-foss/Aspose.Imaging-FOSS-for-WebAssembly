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

## Byte API

```js
import { detectFormat, probe } from './imaging.js';

const bytes = Uint8Array.of(71, 73, 70, 56, 57, 97, 32, 0, 24, 0, 0, 0, 0);
detectFormat(bytes); // "Gif"
probe(bytes); // { format: "Gif", width: 32, height: 24, bitDepth: null, frameCount: null }
```

The module initializes the runtime during import. Both functions then take a `Uint8Array` and return synchronously. Detection copies up to 132 signature bytes. Probing copies the supplied view into managed memory. Format names follow the C# enum, including `"Unknown"`. Each unavailable numeric field is `null`.

## File and Blob API

```js
import { detectBlobFormat, probeBlob } from './imaging.js';

const file = document.querySelector('input[type=file]').files[0];
const format = await detectBlobFormat(file);
const info = await probeBlob(file);
```

Both functions accept a browser `File` or `Blob`, including a sliced Blob. They return promises with the same format name and metadata fields as the byte API. Detection reads up to 132 bytes. Probing reads the signature first, then seeks to the ranges requested by the C# parser. Each probe caches one window of up to 16 KiB. The total read depends on the format and layout of the file. Browser read failures reject the promise. The demo uses this API for the selected file.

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

## Browser verification

The verifier uses Python 3, Playwright and a locally installed Chrome or Chromium. After publishing the app, run the following commands from the checkout root.

```sh
python3 -m venv artifacts/verification-env
artifacts/verification-env/bin/python -m pip install -r verification/requirements.txt
dotnet build verification/reference/Oracle.csproj -c Release
dotnet verification/reference/bin/Release/net10.0/Oracle.dll upstream/tests/Aspose.Imaging.Foss.Tests/TestData > artifacts/reference.tsv
artifacts/verification-env/bin/python verification/check-browser.py artifacts/release/wwwroot artifacts/reference.tsv
```

Pass `--browser /path/to/chrome` for a nonstandard installation. The verifier serves the published assets on loopback, starts a fresh headless browser, and compares detection and every metadata field with the pinned C# implementation across 7,133 cases for each of the four input types. The corpus includes malformed inputs, partial headers, animations, multipage documents and overlapping signatures.

The stream checks split corpus inputs into chunks of 1–19 bytes. Additional cases cover empty chunks, oversized chunks, reused buffers, reader locks and failures after a partial read. A two-page TIFF crosses a 64 KiB block boundary and points backward to its second directory.

The verifier also creates two sparse files larger than 4 GiB and selects them through a native file input. On a filesystem with sparse-file support they require only a few disk blocks. In Chrome 157 the TIFF directory was found with two reads totaling 174 bytes, and the PNG animation header with two reads totaling 152 bytes. A padded TIFF checks the full 16 KiB window, concurrent probes and a failed directory read.

With .NET SDK 10.0.114 and Chrome 157 on Linux, all 7,133 cases matched. The browser requested eight module and runtime assets totaling 4,584,285 bytes uncompressed. Compressing those assets individually with gzip level 9 gives an estimated 1,747,238 bytes. These figures exclude the test harness, corpus and demo page.

## Porting stages

| Stage | Deliverable | Acceptance check |
| --- | --- | --- |
| 1 (complete) | Browser byte API and working file-picker demo | Match the native C# corpus in a real browser and measure initial runtime payload. |
| 2 (complete) | Random access to browser File and Blob inputs | Match byte results and verify bounded reads at large offsets. |
| 3 (complete) | Forward-only ReadableStream input | Verify short chunks, EOF, read failures and buffering on multi-page images. |
| 4 | Web Worker and cancellation | Keep the UI responsive and verify cancellation before and during probing. |
| 5 | JavaScript package and TypeScript declarations | Install the package in a separate consumer and test runtime asset resolution. |
| 6 | Size and performance tuning | Measure cold startup, repeat probes and memory alongside the TypeScript port. |
| 7 | Cross-browser release verification | Run the corpus in Chromium, Firefox and WebKit and verify the distributable package. |
