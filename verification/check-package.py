"""Install a local npm archive, compile a TypeScript consumer and load its assets in Chromium."""
import argparse
import functools
import http.server
from pathlib import Path
import shutil
import subprocess
import tempfile
import threading

from playwright.sync_api import sync_playwright


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("--browser", default=shutil.which("chromium") or shutil.which("google-chrome-stable"))
    args = parser.parse_args()
    if not args.browser:
        parser.error("Pass --browser with the path to Chrome or Chromium")
    fixture = Path(__file__).with_name("package")
    with tempfile.TemporaryDirectory() as directory:
        consumer = Path(directory)
        (consumer / "package.json").write_text('{"private":true,"type":"module"}')
        subprocess.run(["npm", "install", "--offline", "--ignore-scripts", "--no-audit", "--no-fund",
                        str(args.archive.resolve(strict=True))], cwd=consumer, check=True)
        installed = consumer / "node_modules/aspose-imaging-foss-wasm"
        for suffix, module in [("", "imaging.js"), ("/worker", "imaging-worker.js")]:
            resolved = subprocess.check_output(
                ["node", "--input-type=module", "-e",
                 f"console.log(import.meta.resolve('aspose-imaging-foss-wasm{suffix}'))"],
                cwd=consumer, text=True).strip()
            if resolved != (installed / "dist" / module).as_uri():
                raise RuntimeError(f"Unexpected package entry point {resolved}")

        site = consumer / "public"
        app = site / "apps/editor"
        app.mkdir(parents=True)
        shutil.copy(fixture / "consumer.ts", consumer)
        shutil.copy(fixture / "index.html", app)
        subprocess.run(["tsc", "--strict", "--target", "ES2022", "--module", "NodeNext",
                        "--outDir", str(app), "consumer.ts"], cwd=consumer, check=True)
        shutil.copytree(installed / "dist", site / "vendor/imaging")

        handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=site)
        with http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
            thread = threading.Thread(target=server.serve_forever, daemon=True)
            thread.start()
            try:
                with sync_playwright() as playwright:
                    browser = playwright.chromium.launch(executable_path=args.browser, chromium_sandbox=True)
                    page = browser.new_page()
                    page.goto(f"http://127.0.0.1:{server.server_port}/apps/editor/")
                    page.evaluate("""() => Promise.race([
                        import('./consumer.js').then(module => module.verify()),
                        new Promise((_, reject) => setTimeout(() => reject(Error('Package test timed out')), 60000))
                    ])""")
                    browser.close()
            finally:
                server.shutdown()
                thread.join()
    print("Installed archive passed strict TypeScript checks and all eight browser API calls.")


if __name__ == "__main__":
    main()
