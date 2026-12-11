# Browser byte-probe benchmark

The benchmark measures the public synchronous `probe(Uint8Array)` call on identical two-page TIFFs. It compares the WebAssembly browser module with the TypeScript byte parser from revision `4efab35591afcf5a53d7b48a2f2e78cb4f792831`. The TypeScript package targets Node.js. Its browser comparison bundle contains the byte parser and a Buffer polyfill. File and Node stream adapters are outside this measurement.

## Results

Six rounds in Chrome 157.0.8103.50 on Linux, Intel Core i7-8650U, .NET SDK 10.0.114. Times and retained memory are medians. HTTP payloads are for the byte API.

| Metric | WASM stage 5 | WASM stage 6 | TypeScript browser bundle |
| --- | ---: | ---: | ---: |
| Cold import and first probe, ms | 465.1 | 432.7 | 26.6 |
| Repeated 256-byte TIFF, µs/call | 172.1 | 170.3 | 17.3 |
| Repeated 16 MiB TIFF, µs/call | 8,217.3 | 219.3 | 12.6 |
| Retained JS heap, MiB | 3.10 | 3.13 | 1.37 |
| WASM linear-memory capacity after probes, MiB | 78 | 32 | — |
| Decoded HTTP body bytes | 4,584,285 | 4,586,269 | 38,769 |
| Gzip HTTP body bytes | 1,747,232 | 1,747,760 | 12,327 |

The new large-view path transfers the signature and the requested ranges. On this sparse-directory workload it reduced the median 16 MiB probe time by a factor of 37.5 and kept the WASM heap at 32 MiB. Formats that scan the whole image can request many more ranges. Small ordinary views still cross the bridge in one call. Cold ranges overlapped (376–561 ms for stage 5 and 369–479 ms for stage 6).

The change added 528 gzip bytes to the byte API. A separate browser run with the published Brotli sidecars transferred 1,450,623 bytes for stage 6 and 11,209 bytes for the Brotli-compressed TypeScript bundle. For static hosting, negotiate Brotli for clients that advertise `br` and return `Vary: Accept-Encoding`. The npm distribution contains uncompressed assets that hosting infrastructure can compress.

## Reproduce

Use the Python verification environment and Chrome from the main README. Set `TS_PORT` to a checkout of the TypeScript port at the revision above. From this repository, build the WASM site and the comparison bundle.

```sh
dotnet publish src/Imaging.Wasm.csproj -c Release -o artifacts/release
npm install --prefix artifacts/perf-tools --no-audit --no-fund esbuild@0.25.12 buffer@6.0.3
echo "export { Buffer } from 'buffer/';" > artifacts/perf-tools/buffer-global.js
artifacts/perf-tools/node_modules/.bin/esbuild "$TS_PORT/src/probe.ts" \
    --bundle --minify --format=esm --target=es2022 \
    --inject:artifacts/perf-tools/buffer-global.js --outfile=artifacts/typescript-probe.js
artifacts/verification-env/bin/python verification/performance/measure.py \
    --wasm artifacts/release/wwwroot --typescript artifacts/typescript-probe.js --runs 6
```

For a before/after comparison add `--baseline /path/to/previous/dist`. The baseline in this report came from the stage 5 package at `51029ae`. The script prints all samples and their medians as JSON.

## Method

Each sample starts a fresh headless Chrome process and profile. A loopback server sends gzip level 9 responses. The script rotates implementation order across rounds. Cold time runs from the start of dynamic import to the first checked result. It includes module requests, decompression and runtime initialization. Browser startup and input construction occur outside that interval. Payload counts sum the encoded and decoded HTTP response bodies requested during the import.

Both inputs are nonzero-offset views. Their first directory sits at the end of the view and points back to the second. Each probe checks the format, dimensions, bit depth and page count. The small run times 2,000 calls after 250 warmups. The 16 MiB run times 32 calls after three warmups. The same input is reused within a timed batch.

After the batches, Chrome collects JavaScript garbage. The benchmark reads live V8 heap bytes via CDP and WebAssembly linear-memory capacity via the .NET runtime. These are separate measurements. They exclude process overhead and do not measure peak RSS. The large input remains reachable during sampling.

To check Brotli transfer sizes, use the `.br` sidecars produced by `dotnet publish` and prepare one for the TypeScript bundle. Run the same command with `--encoding br`. The server sends the sidecar bytes under the original URL and MIME type with `Content-Encoding: br`.

```sh
node --input-type=module -e "
import { readFileSync, writeFileSync } from 'node:fs';
import { brotliCompressSync } from 'node:zlib';
const file = 'artifacts/typescript-probe.js';
writeFileSync(file + '.br', brotliCompressSync(readFileSync(file)));
"
```
