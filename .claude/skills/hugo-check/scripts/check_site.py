#!/usr/bin/env python3
"""Build the site into a temporary folder and scan the HTML for problems.

Uses only the standard library. Exit codes: 0 no errors, 1 errors, 2 no build.
"""
import os
import re
import shutil
import subprocess
import sys
import tempfile
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import unquote, urljoin, urlsplit

ROOT = Path(__file__).resolve().parents[4]
HEAVY_BYTES = 1_000_000
PLACEHOLDER = re.compile(r"\b(bla\s?bla\w*|lorem ipsum|todo|tbd)\b", re.I)


class Page(HTMLParser):
    def __init__(self):
        super().__init__()
        self.title, self.in_title = "", False
        self.description = False
        self.ids, self.links, self.images = [], [], []
        self.problems, self.text = [], []
        self.mains = 0
        self.skip = None

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if a.get("id"):
            self.ids.append(a["id"])
        if tag == "title":
            self.in_title = True
        elif tag in ("script", "style"):
            self.skip = tag
        elif tag == "main":
            self.mains += 1
        elif tag == "meta" and a.get("name") == "description" and a.get("content"):
            self.description = True
        elif tag == "a" and not a.get("href"):
            self.problems.append(f"link without href: {a}")
        elif tag == "img" and "alt" not in a:
            self.problems.append(f"image without alt: {a.get('src')}")
        if "area-label" in a:
            self.problems.append(f'misspelled aria-label on <{tag}> "{a["area-label"]}"')
        for name in ("href", "src"):
            if a.get(name):
                self.links.append(a[name])
        if tag == "img" and a.get("src"):
            self.images.append(a["src"])

    def handle_endtag(self, tag):
        if tag == "title":
            self.in_title = False
        if tag == self.skip:
            self.skip = None

    def handle_data(self, data):
        if self.in_title:
            self.title += data
        elif not self.skip:
            self.text.append(data)


def find_hugo():
    return os.environ.get("HUGO_BIN") or shutil.which("hugo")


def pinned_version():
    workflow = ROOT / ".github/workflows/hugo-build.yaml"
    match = re.search(r"hugo-version:\s*['\"]?([\d.]+)", workflow.read_text())
    return match.group(1) if match else None


def main():
    hugo = find_hugo()
    if not hugo:
        print("NOT RUN: Hugo was not found on PATH or in HUGO_BIN.")
        return 2

    errors, warnings = [], []
    try:
        version = subprocess.run([hugo, "version"], capture_output=True, text=True).stdout
    except OSError as exc:
        print(f"NOT RUN: could not start Hugo: {exc}")
        return 2
    pinned = pinned_version()
    if pinned and not re.search(rf"v{re.escape(pinned)}\b", version):
        warnings.append(f"local Hugo differs from CI ({pinned}): {version.strip()}")

    with tempfile.TemporaryDirectory(prefix="hugo-check-") as tmp:
        out = Path(tmp)
        build = subprocess.run(
            [hugo, "--minify", "--destination", tmp], cwd=ROOT, capture_output=True, text=True
        )
        if build.returncode:
            print("BUILD FAILED\n" + build.stdout + build.stderr)
            return 2

        pages = {}
        for path in sorted(out.rglob("*.html")):
            page = Page()
            page.feed(path.read_text(encoding="utf-8"))
            pages[path] = page

        def target(page_path, link):
            """Return (file, fragment) for an internal link, or None if external."""
            base = "http://site/" + page_path.relative_to(out).as_posix()
            url = urlsplit(urljoin(base, link))
            if url.scheme != "http" or url.netloc != "site":
                return None
            file = out / unquote(url.path).lstrip("/")
            return (file / "index.html" if file.is_dir() else file), unquote(url.fragment)

        used_images = {}
        for path, page in pages.items():
            name = "/" + path.relative_to(out).as_posix().removesuffix("index.html")
            errors += [f"{name}: {p}" for p in sorted(set(page.problems))]
            if not page.title.strip():
                errors.append(f"{name}: empty <title>")
            if not page.description:
                warnings.append(f"{name}: no meta description")
            if page.mains != 1:
                warnings.append(f"{name}: {page.mains} <main> elements")
            for dup in sorted({i for i in page.ids if page.ids.count(i) > 1}):
                errors.append(f'{name}: id "{dup}" used more than once')
            found = PLACEHOLDER.search(" ".join(page.text))
            if found:
                errors.append(f'{name}: placeholder text "{found.group(0)}"')
            for link in sorted(set(page.links)):
                hit = target(path, link)
                if not hit:
                    continue
                file, fragment = hit
                if not file.exists():
                    errors.append(f"{name}: broken link {link}")
                elif fragment and fragment != "top" and file in pages:
                    if fragment not in pages[file].ids:
                        errors.append(f"{name}: no such anchor {link}")
            for src in page.images:
                hit = target(path, src)
                if hit and hit[0].exists():
                    used_images.setdefault(hit[0], set()).add(name)

        for file, users in sorted(used_images.items(), key=lambda i: -i[0].stat().st_size):
            size = file.stat().st_size
            if size > HEAVY_BYTES:
                where = ", ".join(sorted(users))
                warnings.append(f"{size / 1e6:.1f} MB image /{file.relative_to(out)} on {where}")
        total = sum(f.stat().st_size for f in out.rglob("*") if f.is_file())

    print(f"Built {len(pages)} pages, {total / 1e6:.0f} MB in total.")
    for label, items in (("ERRORS", errors), ("WARNINGS", warnings)):
        print(f"\n{label} ({len(items)})")
        for item in items:
            print(f"  - {item}")
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
