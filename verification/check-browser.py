"""Compare the published ES module with C# and exercise large disk-backed Files in Chromium."""
import argparse
import functools
import gzip
import http.server
import json
from pathlib import Path
import shutil
import struct
import tempfile
import threading

from playwright.sync_api import sync_playwright


def sparse_images(directory):
    # Classic TIFF supports a 32-bit directory offset. The entries themselves cross 4 GiB.
    tiff = directory / "large.tif"
    with tiff.open("wb") as file:
        file.write(b"II*\0" + struct.pack("<I", 0xfffffff0))
        file.seek(0xfffffff0)
        file.write(struct.pack("<H", 3))
        for tag, value in [(256, 800), (257, 600), (258, 16)]:
            file.write(struct.pack("<HHII", tag, 4, 1, value))
        file.write(bytes(4))

    png = directory / "large.png"
    with png.open("wb") as file:
        file.write(b"\x89PNG\r\n\x1a\n" + struct.pack(">I4sIIB", 13, b"IHDR", 32, 24, 8))
        file.seek(33)
        file.write(struct.pack(">I4s", 0xffffffff, b"iTXt"))
        file.seek(45 + 0xffffffff)
        file.write(struct.pack(">I4sIII", 8, b"acTL", 3, 0, 0))
    return [tiff, png]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("site", type=Path, help="published wwwroot directory")
    parser.add_argument("cases", type=Path, help="TSV produced by the reference executable")
    parser.add_argument("--browser", default=shutil.which("chromium") or shutil.which("google-chrome-stable"))
    args = parser.parse_args()
    if not args.browser:
        parser.error("Pass --browser with the path to Chrome or Chromium")
    site = args.site.resolve()
    if not (site / "imaging.js").is_file():
        parser.error("The published site must contain imaging.js")
    cases = args.cases.read_bytes()
    script = Path(__file__).with_name("browser.js").read_bytes()
    resources = set()

    class Handler(http.server.SimpleHTTPRequestHandler):
        def do_GET(self):
            if self.path == "/check":
                body, mime = b'<!doctype html><input type="file" multiple>', "text/html"
            elif self.path == "/check.js":
                body, mime = script, "text/javascript"
            elif self.path == "/cases.tsv":
                body, mime = cases, "text/plain"
            else:
                file = Path(self.translate_path(self.path))
                if file.is_file():
                    resources.add(file)
                return super().do_GET()
            self.send_response(200)
            self.send_header("Content-Type", mime)
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *args):
            pass

    handler = functools.partial(Handler, directory=site)
    with http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler) as server, tempfile.TemporaryDirectory() as directory:
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            with sync_playwright() as playwright:
                browser = playwright.chromium.launch(executable_path=args.browser, chromium_sandbox=True)
                page = browser.new_page()
                origin = f"http://127.0.0.1:{server.server_port}"
                paths = sparse_images(Path(directory))
                page.goto(f"{origin}/check")
                page.locator("input").set_input_files(paths)
                report = page.evaluate("""() => Promise.race([
                    import('/check.js').then(module => module.verify()),
                    new Promise((_, reject) => setTimeout(() => reject(Error('Verification timed out')), 180000))
                ])""")
                page.goto(origin)
                page.wait_for_function("document.querySelector('#image')?.disabled === false")
                page.locator("#image").set_input_files(paths[0])
                page.wait_for_function("document.querySelector('#result').textContent.startsWith('{')")
                if json.loads(page.locator("#result").text_content()) != {
                    "format": "Tiff", "width": 800, "height": 600, "bitDepth": 16, "frameCount": 1
                }:
                    raise RuntimeError("The file picker returned unexpected TIFF metadata")
                # Dispatch in one browser task so the cancel always precedes the worker reply.
                page.evaluate("""() => {
                    document.querySelector('#image').dispatchEvent(new Event('change'));
                    document.querySelector('#cancel').click();
                }""")
                page.wait_for_function("document.querySelector('#result').textContent === 'Cancelled'")
                page.locator("#image").set_input_files(paths[1])
                page.wait_for_function("document.querySelector('#result').textContent.includes('Png')")
                if page.evaluate("performance.getEntriesByType('resource').some(r => r.name.includes('/_framework/'))"):
                    raise RuntimeError("Demo loaded the WASM runtime on the page thread")
                browser.close()
        finally:
            server.shutdown()
            thread.join()
    if report["count"] != 7133 or not any(p.suffix == ".wasm" for p in resources):
        raise SystemExit("Missing browser results or WebAssembly runtime")
    for measurement in report["largeFiles"]:
        print(measurement)
    raw_size = sum(p.stat().st_size for p in resources)
    gzip_size = sum(len(gzip.compress(p.read_bytes(), compresslevel=9, mtime=0)) for p in resources)
    print(f'{report["count"]} cases matched for bytes, Blob, File and ReadableStream; {len(resources)} module/runtime assets: '
          f'{raw_size:,} bytes raw, {gzip_size:,} bytes with gzip -9 (estimated).')


if __name__ == "__main__":
    main()
