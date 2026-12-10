# Aspose.Imaging FOSS for WebAssembly

A browser ES module for detecting image formats and reading image metadata locally. It builds the original C# parsers from the [pinned Aspose.Imaging.Foss revision](https://github.com/aspose-imaging-foss/Aspose.Imaging.Foss/tree/0f8899ff8372f6fd5b0d374a1c6b532b7c4cf92f) into a .NET WebAssembly browser app. Stage 1 supports PNG/APNG, JPEG, GIF, BMP, WebP, ICO, TIFF, PSD, EMF, WMF, DICOM, DjVu, AVIF and HEIC.

## Build and run

Use Git and the .NET 10 SDK. Run the following from the checkout root. The C# sources are a Git submodule. The prototype uses the .NET interpreter and the prebuilt browser runtime supplied by NuGet.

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

The module initializes the runtime during import. Both functions then take a `Uint8Array` and return synchronously. Detection copies up to 132 signature bytes. Probing copies the supplied view into managed memory. Format names follow the C# enum, including `"Unknown"`. Each unavailable numeric field is `null`. The prototype file picker reads the entire selected file into memory.

## Browser verification

With Python 3 and Chrome or Chromium installed, publish the browser app, then run:

```sh
dotnet build verification/reference/Oracle.csproj -c Release
dotnet verification/reference/bin/Release/net10.0/Oracle.dll upstream/tests/Aspose.Imaging.Foss.Tests/TestData > artifacts/reference.tsv
python3 verification/check-browser.py artifacts/release/wwwroot artifacts/reference.tsv
```

Pass `--browser /path/to/chrome` for a nonstandard installation. The verifier serves the published assets on loopback, starts a fresh headless browser, and compares detection and every metadata field with the pinned C# implementation across 7,133 cases. The corpus includes malformed inputs, partial headers, animations, multipage documents and overlapping signatures.

With .NET SDK 10.0.114 and Chrome 157 on Linux, all 7,133 cases matched. The browser requested eight module and runtime assets totaling 4,555,886 bytes uncompressed. Compressing those assets individually with gzip level 9 gives an estimated 1,734,874 bytes. These figures exclude the test harness, corpus and demo page.

## Porting stages

| Stage | Deliverable | Acceptance check |
| --- | --- | --- |
| 1 (complete) | Browser byte API and working file-picker demo | Match the native C# corpus in a real browser and measure initial runtime payload. |
| 2 | Random access to browser File and Blob inputs | Match byte results and verify bounded reads at large offsets. |
| 3 | Forward-only ReadableStream input | Verify short chunks, EOF, read failures and buffering on multi-page images. |
| 4 | Web Worker and cancellation | Keep the UI responsive and verify cancellation before and during probing. |
| 5 | JavaScript package and TypeScript declarations | Install the package in a separate consumer and test runtime asset resolution. |
| 6 | Size and performance tuning | Measure cold startup, repeat probes and memory alongside the TypeScript port. |
| 7 | Cross-browser release verification | Run the corpus in Chromium, Firefox and WebKit and verify the distributable package. |
