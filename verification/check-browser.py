"""Compare the published ES module with the pinned C# corpus in headless Chromium."""
import argparse
import functools
import gzip
import http.server
import json
from pathlib import Path
import queue
import shutil
import subprocess
import tempfile
import threading


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("site", type=Path, help="published wwwroot directory")
    parser.add_argument("cases", type=Path, help="TSV produced by the reference executable")
    parser.add_argument("--browser", default=shutil.which("chromium") or shutil.which("google-chrome-stable"))
    args = parser.parse_args()
    if not args.browser:
        parser.error("Pass --browser with the path to Chrome or Chromium")
    site = args.site.resolve()
    cases = args.cases.read_bytes()
    script = Path(__file__).with_name("browser.js").read_bytes()
    reports = queue.Queue()
    resources = set()

    class Handler(http.server.SimpleHTTPRequestHandler):
        def do_GET(self):
            if self.path == "/check":
                body = b'<!doctype html><script type="module" src="/check.js"></script>'
                mime = "text/html"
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

        def do_POST(self):
            if self.path != "/result":
                return self.send_error(404)
            data = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
            self.send_response(204)
            self.end_headers()
            reports.put(data)

        def log_message(self, *args):
            pass

    if not (site / "imaging.js").is_file():
        parser.error("The published site must contain imaging.js")
    handler = functools.partial(Handler, directory=site)
    with http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler) as server, tempfile.TemporaryDirectory() as profile:
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        url = f"http://127.0.0.1:{server.server_port}/check"
        browser = subprocess.Popen([args.browser, "--headless", "--disable-gpu", "--no-first-run",
                                    "--disable-background-networking", f"--user-data-dir={profile}", url])
        try:
            report = reports.get(timeout=90)
        except queue.Empty:
            raise SystemExit("Browser check timed out")
        finally:
            browser.terminate()
            try:
                browser.wait(timeout=5)
            except subprocess.TimeoutExpired:
                browser.kill()
                browser.wait()
            server.shutdown()
            thread.join()
    if "error" in report:
        raise SystemExit(report["error"])
    if report.get("count") != 7133 or not any(p.suffix == ".wasm" for p in resources):
        raise SystemExit("Missing browser results or WebAssembly runtime")
    raw_size = sum(p.stat().st_size for p in resources)
    gzip_size = sum(len(gzip.compress(p.read_bytes(), compresslevel=9, mtime=0)) for p in resources)
    print(f'{report["count"]} cases matched; {len(resources)} module/runtime assets: '
          f'{raw_size:,} bytes raw, {gzip_size:,} bytes with gzip -9 (estimated).')


if __name__ == "__main__":
    main()
