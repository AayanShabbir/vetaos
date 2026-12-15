#!/usr/bin/env python3
"""Gallery and token-sync checks for the R6 React design system."""
from __future__ import annotations

import json
import pathlib
import re
import unittest

REPO = pathlib.Path(__file__).resolve().parent.parent
LEGACY_GALLERY = REPO / "gallery.html"
WEB_INDEX = REPO / "web" / "index.html"
APP_TSX = REPO / "web" / "src" / "App.tsx"
GALLERY_PAGE = REPO / "web" / "src" / "gallery" / "GalleryPage.tsx"
GALLERY_CSS = REPO / "web" / "src" / "gallery" / "Gallery.module.css"
GALLERY_TEST = REPO / "web" / "src" / "gallery" / "GalleryPage.test.tsx"
TOKENS_JSON = REPO / "tokens.json"
TOKENS_CSS = REPO / "web" / "src" / "tokens" / "tokens.css"


def css_root_vars(css: str) -> dict[str, str]:
    """Values declared in the first :root block, which is the base theme."""
    head = css.split("}", 1)[0]
    return {
        m.group(1): re.sub(r"\s+", " ", m.group(2).strip())
        for m in re.finditer(r"(--[a-zA-Z0-9_-]+)\s*:\s*([^;]+);", head)
    }


def json_css_vars(data: dict) -> dict[str, str]:
    out: dict[str, str] = {}

    def walk(node: object) -> None:
        if not isinstance(node, dict):
            return
        ext = node.get("$extensions", {})
        veta = ext.get("vetaos", {}) if isinstance(ext, dict) else {}
        if "$value" in node and isinstance(veta, dict) and "cssVar" in veta:
            out[veta["cssVar"]] = re.sub(r"\s+", " ", str(node["$value"]).strip())
            return
        for key, value in node.items():
            if key in ("modes", "$extensions", "meta", "statusContract", "holographicStatusContract"):
                continue
            if isinstance(value, dict):
                walk(value)

    walk(data)
    return out


class GalleryTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.css_vars = css_root_vars(TOKENS_CSS.read_text(encoding="utf-8"))
        cls.json_vars = json_css_vars(json.loads(TOKENS_JSON.read_text(encoding="utf-8")))

    def test_legacy_gallery_pruned_and_react_route_registered(self) -> None:
        self.assertFalse(LEGACY_GALLERY.exists(), "Legacy gallery.html must be pruned at R6")

        def source(name: str) -> str:
            p = REPO / "web" / "src" / name
            text = p.read_text(encoding="utf-8") if p.is_file() else ""
            return re.sub(r"(?m)^\s*//.*$", "", re.sub(r"/\*.*?\*/", "", text, flags=re.S))

        prod = source("ProductionApp.tsx")
        lazy = re.search(
            r"\bconst\s+(\w+)\s*=\s*lazy\(\s*\(\)\s*=>\s*import\(\s*['\"]([^'\"]+)['\"]\s*\)"
            r"\s*\.then\(\s*\(\s*(\w+)\s*\)\s*=>\s*\(\s*\{\s*default\s*:\s*\3\.(\w+)\s*\}\s*\)"
            r"\s*\)\s*,?\s*\)\s*;", prod, flags=re.S,
        )
        if lazy is None:
            self.fail("production App must lazy-load a gallery route component")
        lazy_var, lazy_spec, _, member = lazy.groups()
        self.assertEqual(lazy_spec, "./App", "production App must lazy-import the App re-export module")
        self.assertRegex(source("main.tsx"), r"import\s*\{\s*App\s*\}\s*from\s*['\"]\./ProductionApp['\"]",
                         "main entry must import the production App")
        self.assertRegex(prod, r"<AppRouteTree\b[^>]*\bgallery\s*=\s*\{\s*" + re.escape(lazy_var) + r"\s*\}",
                         "the lazy gallery component must be wired into the shared route tree")
        self.assertNotRegex(prod, r"(?m)^\s*import\b[^;]*\bfrom\s*['\"]" + re.escape(lazy_spec) + r"['\"]",
                            "the gallery route module must not be statically imported into the production entry")
        app = source("App.tsx")
        self.assertRegex(app, r"export\s*\{[^}]*\b" + re.escape(member) + r"\b[^}]*\}\s*from\s*['\"]\./DirectAppRoutes['\"]",
                         f"App must re-export {member} from the direct route module")
        direct = source("DirectAppRoutes.tsx")
        self.assertRegex(direct, r"import\s*\{[^}]*\bGalleryPage\b[^}]*\}\s*from\s*['\"]\./gallery/GalleryPage['\"]",
                         "GalleryPage must be imported from its module")
        self.assertRegex(direct, r"export\s+function\s+" + re.escape(member) + r"\s*\(\s*\)\s*\{\s*return\s*<GalleryPage\s*/>\s*;?\s*\}",
                         f"{member} must render GalleryPage")
        self.assertRegex(direct, r"<AppRouteTree\b[^>]*\bgallery\s*=\s*\{\s*GalleryPage\s*\}",
                         "direct routes must map GalleryPage for direct callers too")
        routes = source("routes.tsx")
        tags = re.findall(r"<Route\b(?:[^>{}]|\{[^{}]*\})*>", routes, flags=re.S)
        gallery_routes = [tag for tag in tags if re.search(r'\bpath\s*=\s*["\']/gallery["\']', tag)]
        self.assertEqual(len(gallery_routes), 1, "the shared route tree must register /gallery exactly once")
        self.assertRegex(gallery_routes[0], r"\belement\s*=\s*\{\s*<\s*Gallery\s*/>\s*\}",
                         "/gallery must render the injected gallery component")
        self.assertRegex(routes, r"function\s+AppRouteTree\s*\(\s*\{[^}]*\bgallery\s*:\s*Gallery\b[^}]*\}",
                         "AppRouteTree must accept the injected gallery prop")

    def test_gallery_sources_and_fonts_linked(self) -> None:
        index_text = WEB_INDEX.read_text(encoding="utf-8")
        self.assertIn('href="/assets/fonts/fonts.css"', index_text)
        self.assertTrue(GALLERY_PAGE.exists())
        self.assertTrue(GALLERY_CSS.exists())
        self.assertIn("./Gallery.module.css", GALLERY_PAGE.read_text(encoding="utf-8"))

    def test_gallery_frontend_test_counterpart_exists(self) -> None:
        # Rendered section/ID/orb assertions live in web/src/gallery/GalleryPage.test.tsx
        self.assertTrue(GALLERY_TEST.exists())
        test_text = GALLERY_TEST.read_text(encoding="utf-8")
        self.assertIn("GalleryPage", test_text)

if __name__ == "__main__":
    unittest.main()
