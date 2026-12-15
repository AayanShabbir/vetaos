#!/usr/bin/env python3
"""R6 React shell & Python bridge separation verification suite."""
from __future__ import annotations

import pathlib
import re
import unittest
from html.parser import HTMLParser

REPO = pathlib.Path(__file__).resolve().parent.parent
WEB_INDEX = REPO / "web" / "index.html"
WEB_MAIN = REPO / "web" / "src" / "main.tsx"
EARTH_STAGE = REPO / "web" / "src" / "shell" / "EarthStage.tsx"
PUBLIC_EARTH_JS = REPO / "web" / "public" / "js" / "earth.js"

DELETED_LEGACY_REFS = (
    "js/assistant.js",
    "js/batch.js",
    "js/charts.js",
    "js/domains.js",
    "js/nav.js",
    "js/orb.js",
    "js/pipelines.js",
    "js/settings.js",
    "js/tabs.js",
    "js/wallpaper.js",
    "styles/apple.css",
    "styles/components.css",
    "styles/hud.css",
    "styles/layout.css",
    "styles/shell.css",
    "styles/shell-v2.css",
    "styles/r18-engine-pipelines.css",
)


class GlassShellTests(unittest.TestCase):
    """Verifies the R6 React shell entry, local vendor links, and Earth bridge parity."""

    def test_web_index_mounts_root_and_uses_local_assets_only(self) -> None:
        html = WEB_INDEX.read_text(encoding="utf-8")

        class ShellParser(HTMLParser):
            VOID = {"area", "base", "br", "col", "embed", "hr", "img", "input", "link",
                    "meta", "param", "source", "track", "wbr"}

            def __init__(self) -> None:
                super().__init__(convert_charrefs=True)
                self.stack: list[tuple[str, bool]] = []
                self.roots: list[tuple[int, str]] = []
                self.modules: list[int] = []
                self.text = self.h1 = ""
                self.main_ok = self.mark_ok = self.root_script = False
                self.status_live: str | None = None
                self.order = 0

            def handle_starttag(self, tag, attrs):
                self.order += 1
                a = dict(attrs)
                inside = a.get("id") == "root" or bool(self.stack and self.stack[-1][1])
                if a.get("id") == "root":
                    self.roots.append((self.order, tag))
                if tag == "script" and a.get("type") == "module" and a.get("src") == "/src/main.tsx":
                    self.modules.append(self.order)
                if inside:
                    self.main_ok |= tag == "main" and bool(a.get("aria-label") or a.get("aria-labelledby"))
                    self.mark_ok |= tag == "img" and a.get("src") == "/assets/sprites/vetaos-mark.svg"
                    self.root_script |= tag == "script"
                    if a.get("role") == "status":
                        self.status_live = a.get("aria-live")
                if tag not in self.VOID:
                    self.stack.append((tag, inside))

            handle_startendtag = handle_starttag

            def handle_endtag(self, tag) -> None:
                while self.stack and self.stack.pop()[0] != tag:
                    pass

            def handle_data(self, data) -> None:
                if self.stack and self.stack[-1][1]:
                    self.text += data
                if any(t == "h1" and inside for t, inside in self.stack):
                    self.h1 += data

        parser = ShellParser()
        parser.feed(html)
        self.assertEqual(len(parser.roots), 1, "web/index.html must contain exactly one active #root mount element")
        root_order, root_tag = parser.roots[0]
        self.assertEqual(root_tag, "div", "#root must be the div mount element")
        root_text = parser.text.strip()
        self.assertTrue(root_text, "#root must contain meaningful pre-JS shell content")
        self.assertTrue(parser.main_ok, "#root must contain an accessible <main> shell entry")
        self.assertIn("VetaOS", parser.h1, "#root must contain a VetaOS heading")
        self.assertIn("Horizon", root_text)
        self.assertEqual(parser.status_live, "polite", "#root must contain an accessible status with aria-live=polite")
        self.assertTrue(parser.mark_ok, "#root must show the local VetaOS mark before JS")
        self.assertFalse(parser.root_script, "#root must not contain scripts")
        self.assertEqual(len(parser.modules), 1, "web/index.html must load the module entry once")
        self.assertLess(root_order, parser.modules[0], "#root shell must precede the module entry")
        self.assertIn('src="/src/main.tsx"', html)
        for href in (
            "/assets/fonts/fonts.css",
            "/vendor/uplot/uPlot.min.css",
            "/vendor/gridstack/gridstack.min.css",
        ):
            with self.subTest(href=href):
                self.assertIn(f'href="{href}"', html)
        for legacy in DELETED_LEGACY_REFS:
            with self.subTest(legacy=legacy):
                self.assertNotIn(legacy, html)

    def test_web_main_starts_react_app(self) -> None:
        main_src = WEB_MAIN.read_text(encoding="utf-8")
        self.assertIn("createRoot", main_src)
        self.assertIn("<App />", main_src)

    def test_earth_stage_loads_public_earth_js(self) -> None:
        stage_src = EARTH_STAGE.read_text(encoding="utf-8")
        self.assertRegex(stage_src, r"/js/earth\.js")
        self.assertRegex(stage_src, r"import\s*\(")
        self.assertTrue(PUBLIC_EARTH_JS.exists(), "web/public/js/earth.js must exist")

    def test_web_index_has_no_external_urls(self) -> None:
        html = WEB_INDEX.read_text(encoding="utf-8")
        urls = re.findall(r"https?://[^\s'\"<>]+", html, flags=re.I)
        self.assertEqual(urls, [])


if __name__ == "__main__":
    unittest.main()
