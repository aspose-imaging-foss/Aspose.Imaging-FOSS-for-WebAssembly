"""Compare browser byte probes using fresh Chromium processes and the same HTTP content encoding."""
import argparse
from functools import partial
import gzip
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import shutil
import statistics
import threading

from playwright.sync_api import sync_playwright


class Assets(BaseHTTPRequestHandler):
    def __init__(self, *args, files, encoding, **kwargs):
        self.files = files
        self.encoding = encoding
        super().__init__(*args, **kwargs)

    def do_GET(self):
        if self.path == "/":
            data, mime = b'<!doctype html><link rel="icon" href="data:,">', "text/html"
        elif self.path in self.files:
            data, mime = self.files[self.path]
        else:
            return self.send_error(404)
        self.send_response(200)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(data)))
        if self.path != "/":
            self.send_header("Content-Encoding", self.encoding)
        self.send_header("Cross-Origin-Opener-Policy", "same-origin")
        self.send_header("Cross-Origin-Embedder-Policy", "require-corp")
        self.end_headers()
        self.wfile.write(data)

    def log_message(self, *args):
        pass


def measure(chromium, executable, origin, workload, entry):
    browser = chromium.launch(executable_path=executable, chromium_sandbox=True)
    try:
        page = browser.new_page()
        page.goto(origin)
        page.add_script_tag(content=workload)
        cdp = page.context.new_cdp_session(page)
        cold_ms = page.evaluate("url => cold(url)", entry)
        payload = page.evaluate("""() => performance.getEntriesByType('resource')
            .filter(e => e.name.startsWith(location.origin + '/modules/'))
            .reduce((out,e) => [out[0]+e.decodedBodySize, out[1]+e.encodedBodySize], [0,0])""")
        if min(payload) <= 0:
            raise RuntimeError("Missing Resource Timing sizes")
        page.evaluate("repeat(small, 250)")
        small_us = page.evaluate("repeat(small, 2000)")
        page.evaluate("globalThis.large = makeTiff(16 * 1024 * 1024); void 0")
        page.evaluate("repeat(large, 3)")
        large_us = page.evaluate("repeat(large, 32)")
        cdp.send("HeapProfiler.collectGarbage")
        heap = cdp.send("Runtime.getHeapUsage")["usedSize"]
        linear = page.evaluate("globalThis.getDotnetRuntime?.(0).localHeapViewU8().byteLength ?? 0")
        return dict(cold_ms=cold_ms, small_us=small_us, large_us=large_us,
                    js_heap_bytes=heap, wasm_linear_bytes=linear, raw_bytes=payload[0], encoded_bytes=payload[1])
    finally:
        browser.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--wasm", type=Path, required=True, help="published wwwroot or package dist")
    parser.add_argument("--typescript", type=Path, required=True, help="browser bundle exporting probe")
    parser.add_argument("--baseline", type=Path, help="previous WASM dist")
    parser.add_argument("--encoding", choices=["gzip", "br"], default="gzip",
                        help="Use gzip level 9 or the supplied .br sidecar files")
    parser.add_argument("--runs", type=int, default=5)
    parser.add_argument("--browser", default=shutil.which("chromium") or shutil.which("google-chrome-stable"))
    args = parser.parse_args()
    if not args.browser or args.runs < 1:
        parser.error("A Chromium executable and a positive run count are required")

    files = {}
    entries = {}
    for name, path in [('wasm', args.wasm), ('typescript', args.typescript), ('baseline', args.baseline)]:
        if path is None:
            continue
        root = path.parent if name == 'typescript' else path
        entry = path if name == 'typescript' else root / 'imaging.js'
        entries[name] = f"/modules/{name}/{entry.name}"
        assets = [entry] if name == 'typescript' else [entry, *(root / '_framework').iterdir()]
        for asset in assets:
            if asset.suffix not in {'.js', '.wasm', '.json'}:
                continue
            url = f"/modules/{name}/{asset.relative_to(root).as_posix()}"
            mime = {'.js': 'text/javascript', '.wasm': 'application/wasm', '.json': 'application/json'}[asset.suffix]
            if args.encoding == 'gzip':
                data = gzip.compress(asset.read_bytes(), compresslevel=9, mtime=0)
            else:
                sidecar = Path(str(asset) + '.br')
                if not sidecar.is_file():
                    parser.error(f"Missing Brotli asset {sidecar}")
                data = sidecar.read_bytes()
            files[url] = data, mime

    workload = Path(__file__).with_name('workload.js').read_text()
    samples = {name: [] for name in entries}
    handler = partial(Assets, files=files, encoding=args.encoding)
    with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server, sync_playwright() as playwright:
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            names = list(entries)
            for i in range(args.runs):
                for j in range(len(names)):
                    name = names[(i + j) % len(names)]
                    sample = measure(playwright.chromium, args.browser, f"http://127.0.0.1:{server.server_port}",
                                     workload, entries[name])
                    samples[name].append(sample)
        finally:
            server.shutdown()
            thread.join()
    medians = {name: {key: statistics.median(row[key] for row in rows) for key in rows[0]}
               for name, rows in samples.items()}
    print(json.dumps(dict(encoding=args.encoding, medians=medians, samples=samples), indent=2))


if __name__ == "__main__":
    main()
