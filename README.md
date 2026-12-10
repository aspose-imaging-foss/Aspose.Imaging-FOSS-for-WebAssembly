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

## Browser verification

The verifier uses Python 3, Playwright and a locally installed Chrome or Chromium. After publishing the app, run the following commands from the checkout root.

```sh
python3 -m venv artifacts/verification-env
artifacts/verification-env/bin/python -m pip install -r verification/requirements.txt
dotnet build verification/reference/Oracle.csproj -c Release
dotnet verification/reference/bin/Release/net10.0/Oracle.dll upstream/tests/Aspose.Imaging.Foss.Tests/TestData > artifacts/reference.tsv
artifacts/verification-env/bin/python verification/check-browser.py artifacts/release/wwwroot artifacts/reference.tsv
```

Pass `--browser /path/to/chrome` for a nonstandard installation. The verifier serves the published assets on loopback, starts a fresh headless browser, and compares detection and every metadata field with the pinned C# implementation across 7,133 cases for each of the three input types. The corpus includes malformed inputs, partial headers, animations, multipage documents and overlapping signatures.

The verifier also creates two sparse files larger than 4 GiB and selects them through a native file input. On a filesystem with sparse-file support they require only a few disk blocks. In Chrome 157 the TIFF directory was found with two reads totaling 174 bytes, and the PNG animation header with two reads totaling 152 bytes. A padded TIFF checks the full 16 KiB window, concurrent probes and a failed directory read.

With .NET SDK 10.0.114 and Chrome 157 on Linux, all 7,133 cases matched. The browser requested eight module and runtime assets totaling 4,582,326 bytes uncompressed. Compressing those assets individually with gzip level 9 gives an estimated 1,746,676 bytes. These figures exclude the test harness, corpus and demo page.

## Porting stages

| Stage | Deliverable | Acceptance check |
| --- | --- | --- |
| 1 (complete) | Browser byte API and working file-picker demo | Match the native C# corpus in a real browser and measure initial runtime payload. |
| 2 (complete) | Random access to browser File and Blob inputs | Match byte results and verify bounded reads at large offsets. |
| 3 | Forward-only ReadableStream input | Verify short chunks, EOF, read failures and buffering on multi-page images. |
| 4 | Web Worker and cancellation | Keep the UI responsive and verify cancellation before and during probing. |
| 5 | JavaScript package and TypeScript declarations | Install the package in a separate consumer and test runtime asset resolution. |
| 6 | Size and performance tuning | Measure cold startup, repeat probes and memory alongside the TypeScript port. |
| 7 | Cross-browser release verification | Run the corpus in Chromium, Firefox and WebKit and verify the distributable package. |
