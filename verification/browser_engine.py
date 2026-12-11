"""Shared Playwright launch options for corpus and installed-package checks."""
import shutil


def add_browser_options(parser):
    parser.add_argument("--engine", choices=("chromium", "firefox", "webkit"), default="chromium")
    parser.add_argument("--browser", help="Override the executable for the selected engine")


def launch(playwright, args):
    engine = getattr(playwright, args.engine)
    executable = args.browser
    if args.engine == "chromium":
        executable = executable or shutil.which("chromium") or shutil.which("google-chrome-stable")
        return engine.launch(executable_path=executable, chromium_sandbox=True)
    return engine.launch(executable_path=executable)
