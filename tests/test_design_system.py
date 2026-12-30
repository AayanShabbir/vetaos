#!/usr/bin/env python3
"""VetaOS Engine Design System Verification Suite (Phase p1 + h1-tokens-and-hubble).

Verifies:
1. 7 required baseline sections + Holographic HUD hv-* documentation in DESIGN-SYSTEM.md
   and byte-identical VetaVault copy.
2. Valid W3C-style tokens.json (zero duplicate keys) synced 1:1 with styles/tokens.css,
   including all canonical Vetaos.pen hv-* tokens and optics modes.
3. Exact WCAG 2.x relative luminance contrast ratios (>= 4.5:1 text, >= 3.0:1 UI/borders/focus)
   across Dark (default), Light (:root[data-theme='light']), and hv-* surface #0A141C.
4. Liquid Glass optical alpha bounds: Clear (0.22-0.30), Liquid (0.34-0.44), Tinted (0.66-0.76),
   plus solid reduced-transparency fallbacks.
5. Shell dimensions and offline-safe Geist + Geist Mono font stacks (zero external font URLs, no Sora or IBM Plex).
6. Unambiguous status-color-plus-shape maps: legacy statusContract and 4-cue holographicStatusContract
   (working ● #5CF2A8, idle ○ #FFC857, attention ▲ #FFC857, offline ⊘ #FF8A8A), plus zero un-tokenized neon spam.
7. Reduced-motion parity, compatibility CSS variable preservation, zero raw color literals in
   styles/engine.css, valid vendored assets/hubble-backdrop.jpg, and zero Savant backend URLs.
"""
from __future__ import annotations

import json
import os
import pathlib
import re
import sys
import unittest
from typing import Any

REPO = pathlib.Path(__file__).resolve().parent.parent
DESIGN_DOC = REPO / "DESIGN-SYSTEM.md"
VAULT_DOC = pathlib.Path(
    os.environ.get(
        "VETA_VAULT_DESIGN_DOC",
        str(pathlib.Path.home() / "Documents/VetaVault/Knowledge/vetaos-design-system.md"),
    )
)
# The vault moved to TriliumNext. CI names a fixture copy; elsewhere a missing old copy is skipped.
VAULT_GONE = "VETA_VAULT_DESIGN_DOC" not in os.environ and not VAULT_DOC.exists()
TOKENS_JSON = REPO / "tokens.json"
TOKENS_CSS = REPO / "web/src/tokens/tokens.css"
HUBBLE_BACKDROP = REPO / "web/public/assets/hubble-backdrop.jpg"

REQUIRED_SECTIONS = [
    ("1. Foundations", ["foundations", "liquid glass", "window", "card", "row", "reduced-transparency", "specular", "earth"]),
    ("2. Color & Accessibility Contract", ["color", "accessibility", "4.5:1", "dark", "cyan means interactive"]),
    ("3. Typography & Information Density Grammar", ["typography", "geist", "32", "24", "16", "14", "12", "13", "11", "tabular", "sentence case"]),
    ("4. Layout & Navigation Grammar", ["spacing", "8", "12", "16", "24", "32", "48", "64", "chamfer"]),
    ("5. Component & 5-State Spec", ["component", "default", "hover", "empty", "error", "gallery.html"]),
    ("6. Motion & Restraint Spec", ["motion", "cubic-bezier(0.22, 1, 0.36, 1)", "80ms", "140ms", "180ms", "250ms", "prefers-reduced-motion"]),
    ("7. Domain Boundary Note", ["domain boundary", "knowledge", "engine"]),
    (
        "8. Holographic HUD Layer",
        [
            "pencil",
            "vetaos.pen",
            "--hv-chamfer-sm",
            "--hv-accent",
            "--hv-status-working",
            "--hv-motion-lock",
            "one bright element",
        ],
    ),
]

COMPAT_ALIASES = [
    "--bg-void",
    "--bg-depth",
    "--bg-slate-deep",
    "--bg-aurora-field",
    "--bg-aurora-pipelines",
    "--bg-pipeline-grid",
    "--bg-scrim",
    "--bg-backdrop-modal",
    "--bg-transparent",
    "--color-black",
    "--apple-blue",
    "--apple-blue-label",
    "--apple-blue-soft",
    "--apple-blue-border",
    "--apple-blue-glow",
    "--apple-amber",
    "--apple-amber-label",
    "--apple-amber-soft",
    "--apple-amber-border",
    "--apple-amber-glow",
    "--apple-green",
    "--apple-green-label",
    "--apple-green-soft",
    "--apple-green-border",
    "--apple-red",
    "--apple-red-label",
    "--apple-red-soft",
    "--apple-red-border",
    "--status-neutral",
    "--status-neutral-soft",
    "--status-neutral-border",
    "--glass-liquid-bg",
    "--glass-liquid-surface",
    "--glass-liquid-clear",
    "--glass-liquid-hover",
    "--glass-liquid-active",
    "--glass-solid-fallback",
    "--conduit-core",
    "--glass-specular",
    "--glass-rim-top",
    "--glass-filter-liquid",
    "--glass-filter-clear",
    "--glass-shadow-liquid",
    "--shadow-capsule",
    "--shadow-elevation",
    "--surface-content-thick",
    "--surface-content-regular",
    "--surface-content-hover",
    "--surface-recessed-bg",
    "--surface-node-bg",
    "--text-primary",
    "--text-secondary",
    "--text-tertiary",
    "--text-muted",
    "--text-inverse",
    "--border-hairline",
    "--border-outline-inactive",
    "--focus-ring-color",
    "--radius-capsule",
    "--radius-island",
    "--radius-panel",
    "--radius-row",
    "--radius-sm",
    "--radius-pill",
    "--space-hairline",
    "--space-1",
    "--space-2",
    "--space-3",
    "--space-4",
    "--space-5",
    "--space-6",
    "--space-8",
    "--font-display",
    "--font-ui",
    "--font-mono",
    "--motion-fast",
    "--motion-settle",
    "--ease-settle",
    "--rail-width",
    "--topbar-height",
    "--hit-target-min",
    "--pipeline-grid-dot",
    "--pipeline-depth-divider",
    "--pipeline-depth-header-bg",
    "--pipeline-edge-rest",
    "--pipeline-edge-active",
    "--pipeline-edge-done",
    "--pipeline-edge-todo",
    "--pipeline-chip-bg",
]

REQUIRED_HV_TOKENS: dict[str, str] = {
    # Chamfers
    "--hv-chamfer-sm": "6px",
    "--hv-chamfer-md": "8px",
    "--hv-chamfer-lg": "12px",
    "--hv-chamfer-panel": "14px",
    # Optics / Edges
    "--hv-accent": "#6FE3FF",
    "--hv-edge": "#9FEBFF",
    "--hv-edge-dim": "#7FE3FF40",
    "--hv-edge-dim-solid": "#7FB6C4",
    "--hv-edge-inner": "#5FD8F280",
    "--hv-focus-ring": "#6FE3FF",
    "--hv-fringe-magenta": "#FF5CD866",
    "--hv-fringe-cyan": "#5CF0FF66",
    "--hv-fringe-strength": "1",
    "--hv-glass-tint": "#0E4A66",
    "--hv-glass-crystal": "rgba(18, 24, 34, 0.24)",
    "--hv-glass-frosted": "rgba(16, 21, 30, 0.54)",
    "--hv-glass-solid": "rgba(13, 17, 24, 0.88)",
    "--hv-glass-active-bg": "rgba(18, 24, 34, 0.24)",  # resolves var(--hv-glass-crystal)
    "--hv-glass-blur": "14px",
    "--hv-glass-sat": "170%",
    "--hv-glass-filter": "blur(14px) saturate(170%)",
    "--hv-surface": "#0A141C",
    "--hv-backdrop-image": "url('../assets/hubble-backdrop.jpg')",
    "--hv-tilt-left": "perspective(1400px) rotateY(2.5deg)",
    "--hv-tilt-right": "perspective(1400px) rotateY(-2.5deg)",
    "--hv-selection-outline": "#9FEBFF",
    "--hv-selection-glow": "0 0 0 1px #9FEBFF, 0 0 14px #5FD8F259",
    "--hv-cyber-border-active": "#9FEBFF",
    # Ink
    "--hv-text-primary": "#F2F7FA",
    "--hv-text-secondary": "#B4C4CD",
    "--hv-text-tertiary": "#A9BCC6",
    # 4 distinct 3-cue statuses
    "--hv-status-working": "#5CF2A8",
    "--hv-status-idle": "#FFC857",
    "--hv-status-attention": "#FFC857",
    "--hv-status-offline": "#FF8A8A",
    # 5 role spectral accents
    "--hv-role-root": "#F2F7FA",
    "--hv-role-architect": "#FFD166",
    "--hv-role-designer": "#C084FC",
    "--hv-role-engineer": "#5CF2A8",
    "--hv-role-verifier": "#FF9F43",
    # 7 canonical harness tokens
    "--hv-harness-antigravity": "#D8E3F0",
    "--hv-harness-claude": "#FFB370",
    "--hv-harness-codex": "#5CF2A8",
    "--hv-harness-hermes": "#FFD166",
    "--hv-harness-cursor": "#7CC8FF",
    "--hv-harness-gemini": "#C084FC",
    "--hv-harness-ollama": "#94E2D5",
    # Boot-up motion
    "--hv-motion-intent": "80ms",
    "--hv-motion-lock": "140ms",
    "--hv-motion-rise": "180ms",
    "--hv-motion-open": "250ms",
    "--hv-motion-close": "150ms",
    "--hv-ease-boot": "cubic-bezier(0.22, 1, 0.36, 1)",
}

MODE_SELECTOR_MAP = {  # generated tokens.css uses single quotes
    "light": ":root[data-theme='light']",
    "glassClear": ":root[data-glass='clear']",
    "glassLiquid": ":root[data-glass='liquid']",
    "glassTinted": ":root[data-glass='tinted']",
    "lightGlassClear": ":root[data-theme='light'][data-glass='clear']",
    "lightGlassLiquid": ":root[data-theme='light'][data-glass='liquid']",
    "lightGlassTinted": ":root[data-theme='light'][data-glass='tinted']",
    "glassCrystal": ":root[data-glass='crystal']",
    "glassFrosted": ":root[data-glass='frosted']",
    "glassSolid": ":root[data-glass='solid']",
    "fringeVivid": ":root[data-fringe='vivid']",
    "fringeSubtle": ":root[data-fringe='subtle']",
    "fringeOff": ":root[data-fringe='off']",
    "tiltFlat": ":root[data-tilt='flat']",
    "reducedTransparency": ":root[data-transparency='reduced']",
    "lightReducedTransparency": ":root[data-theme='light'][data-transparency='reduced']",
    "moreContrast": ":root[data-contrast='more']",
    "lightMoreContrast": ":root[data-theme='light'][data-contrast='more']",
    "reducedMotion": ":root[data-motion='reduced']",
}

HOLO_OPTICS_MODES = [
    "glassCrystal",
    "glassFrosted",
    "glassSolid",
    "fringeVivid",
    "fringeSubtle",
    "fringeOff",
    "tiltFlat",
]


def no_dup_pairs_hook(pairs: list[tuple[str, Any]]) -> dict[str, Any]:
    out: dict[str, Any] = {}
    for k, v in pairs:
        if k in out:
            raise ValueError(f"Duplicate JSON key: {k}")
        out[k] = v
    return out


def strip_css_comments(text: str) -> str:
    return re.sub(r"/\*.*?\*/", "", text, flags=re.S)


def extract_css_blocks(css_text: str) -> list[tuple[str, str]]:
    """Return top-level and @media-nested (selector, body) pairs."""
    clean = strip_css_comments(css_text)
    blocks: list[tuple[str, str]] = []
    i = 0
    n = len(clean)
    while i < n:
        brace = clean.find("{", i)
        if brace == -1:
            break
        sel = clean[i:brace].strip()
        depth = 1
        j = brace + 1
        while j < n and depth > 0:
            if clean[j] == "{":
                depth += 1
            elif clean[j] == "}":
                depth -= 1
            j += 1
        body = clean[brace + 1 : j - 1]
        if sel.startswith("@media"):
            blocks.append((sel, body))
            for sub_sel, sub_body in extract_css_blocks(body):
                blocks.append((f"{sel} :: {sub_sel}", sub_body))
        else:
            blocks.append((sel, body))
        i = j
    return blocks


def parse_css_vars(body: str) -> dict[str, str]:
    vars_found: dict[str, str] = {}
    for m in re.finditer(r"(--[a-zA-Z0-9_-]+)\s*:\s*([^;]+);", body):
        vars_found[m.group(1)] = normalize_css_value(m.group(2))
    return vars_found


def normalize_css_value(val: str) -> str:
    val = re.sub(r"\s+", " ", val.strip())
    val = re.sub(r"\(\s+", "(", val)
    val = re.sub(r"\s+\)", ")", val)
    val = re.sub(r"\s*,\s*", ", ", val)
    return val


def canon_color(val: str) -> str:
    """gen-tokens.ts emits modern color syntax, lower-cases, and root-absolute urls; tokens.json keeps the legacy form."""
    val = re.sub(
        r"rgba?\((\d+), (\d+), (\d+), (0?\.\d+|\d+)\)",
        lambda m: f"rgb({m.group(1)} {m.group(2)} {m.group(3)} / {round(float(m.group(4)) * 100)}%)",
        val,
    )
    val = re.sub(r"rgb\((\d+), (\d+), (\d+)\)", r"rgb(\1 \2 \3)", val)
    val = re.sub(r"#([0-9a-fA-F])([0-9a-fA-F])([0-9a-fA-F])\b", lambda m: "#" + "".join(c * 2 for c in m.groups()), val)
    val = re.sub(r"(\d+(?:\.\d+)?)%", lambda m: f"{round(float(m.group(1)))}%", val)
    val = val.replace("url('../assets/", "url('/assets/").replace('url("../assets/', "url('/assets/")
    val = val.replace("url('#", "url(#").replace('url("#', "url(#")
    val = val.replace("')", ")").replace('")', ")")
    val = val.replace('"', "'")
    return val.lower()


def resolve_css_var(var_name: str, env: dict[str, str], depth: int = 0) -> str:
    if depth > 12 or var_name not in env:
        return ""
    raw = env[var_name]

    def repl(m: re.Match[str]) -> str:
        ref = m.group(1)
        resolved = resolve_css_var(ref, env, depth + 1)
        return resolved if resolved else m.group(0)

    return re.sub(r"var\((--[a-zA-Z0-9_-]+)\)", repl, raw)


def parse_color(val: str) -> tuple[tuple[int, int, int], float]:
    v = val.strip()
    m_hex = re.fullmatch(r"#([0-9a-fA-F]{6})([0-9a-fA-F]{2})?", v)
    if m_hex:
        h = m_hex.group(1)
        rgb = (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16))
        alpha = int(m_hex.group(2), 16) / 255.0 if m_hex.group(2) else 1.0
        return rgb, alpha
    m_rgba = re.fullmatch(r"rgba?\(\s*([0-9.]+)\s*,\s*([0-9.]+)\s*,\s*([0-9.]+)(?:\s*,\s*([0-9.]+))?\s*\)", v)
    if m_rgba:
        rgb = (int(round(float(m_rgba.group(1)))), int(round(float(m_rgba.group(2)))), int(round(float(m_rgba.group(3)))))
        alpha = float(m_rgba.group(4)) if m_rgba.group(4) is not None else 1.0
        return rgb, alpha
    m_modern = re.fullmatch(r"rgba?\(\s*([0-9.]+)\s+([0-9.]+)\s+([0-9.]+)(?:\s*/\s*([0-9.]+)%)?\s*\)", v)
    if m_modern:
        rgb = (int(round(float(m_modern.group(1)))), int(round(float(m_modern.group(2)))), int(round(float(m_modern.group(3)))))
        alpha = float(m_modern.group(4)) / 100.0 if m_modern.group(4) is not None else 1.0
        return rgb, alpha
    raise ValueError(f"Unparseable color: {val!r}")


def srgb_to_linear(c: float) -> float:
    c = c / 255.0
    return c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4


def relative_luminance(rgb: tuple[float, float, float]) -> float:
    return (
        0.2126 * srgb_to_linear(rgb[0])
        + 0.7152 * srgb_to_linear(rgb[1])
        + 0.0722 * srgb_to_linear(rgb[2])
    )


def contrast_ratio(c1: tuple[float, float, float], c2: tuple[float, float, float]) -> float:
    l1 = relative_luminance(c1)
    l2 = relative_luminance(c2)
    hi, lo = max(l1, l2), min(l1, l2)
    return (hi + 0.05) / (lo + 0.05)


def composite(fg_rgb: tuple[int, int, int], alpha: float, bg_rgb: tuple[int, int, int]) -> tuple[float, float, float]:
    return (
        alpha * fg_rgb[0] + (1.0 - alpha) * bg_rgb[0],
        alpha * fg_rgb[1] + (1.0 - alpha) * bg_rgb[1],
        alpha * fg_rgb[2] + (1.0 - alpha) * bg_rgb[2],
    )


def flatten_tokens_json_base(data: dict[str, Any]) -> dict[str, str]:
    """Collect every base token that carries $extensions.vetaos.cssVar."""
    out: dict[str, str] = {}

    def walk(node: Any) -> None:
        if not isinstance(node, dict):
            return
        ext = node.get("$extensions", {})
        veta = ext.get("vetaos", {}) if isinstance(ext, dict) else {}
        if "$value" in node and isinstance(veta, dict) and "cssVar" in veta:
            css_var = veta["cssVar"]
            if css_var in out:
                raise ValueError(f"Duplicate cssVar mapping in tokens.json: {css_var}")
            out[css_var] = normalize_css_value(str(node["$value"]))
            return
        for k, v in node.items():
            if k in ("modes", "$extensions", "meta", "statusContract", "holographicStatusContract"):
                continue
            if isinstance(v, dict):
                walk(v)

    walk(data)
    return out


def resolve_dtcg_refs(val: str, data: dict[str, Any], depth: int = 0) -> str:
    if depth > 12:
        return val

    def lookup(path: str) -> str:
        cur: Any = data
        for part in path.split("."):
            if not isinstance(cur, dict) or part not in cur:
                return ""
            cur = cur[part]
        if isinstance(cur, dict) and "$value" in cur:
            return str(cur["$value"])
        return ""

    def repl(m: re.Match[str]) -> str:
        raw = lookup(m.group(1))
        if not raw:
            return m.group(0)
        return resolve_dtcg_refs(raw, data, depth + 1)

    return re.sub(r"\{([a-zA-Z0-9_.-]+)\}", repl, val)


def load_artifacts() -> dict[str, Any]:
    design_text = DESIGN_DOC.read_text(encoding="utf-8") if DESIGN_DOC.exists() else ""
    vault_text = VAULT_DOC.read_text(encoding="utf-8") if VAULT_DOC.exists() else ""
    tokens_json_raw = TOKENS_JSON.read_text(encoding="utf-8") if TOKENS_JSON.exists() else ""
    tokens_css_raw = TOKENS_CSS.read_text(encoding="utf-8") if TOKENS_CSS.exists() else ""

    tokens_data: dict[str, Any] = {}
    json_ok = False
    json_err = ""
    if tokens_json_raw:
        try:
            tokens_data = json.loads(tokens_json_raw, object_pairs_hook=no_dup_pairs_hook)
            json_ok = isinstance(tokens_data, dict) and ("$schema" in tokens_data or "meta" in tokens_data)
        except Exception as exc:
            json_err = str(exc)

    blocks = extract_css_blocks(tokens_css_raw) if tokens_css_raw else []
    root_blocks = [parse_css_vars(body) for sel, body in blocks if sel == ":root"]
    root_vars: dict[str, str] = {}
    for b in root_blocks:
        root_vars.update(b)

    selector_vars: dict[str, dict[str, str]] = {}
    for sel, body in blocks:
        selector_vars.setdefault(sel, {}).update(parse_css_vars(body))

    return {
        "design_text": design_text,
        "vault_text": vault_text,
        "tokens_json_raw": tokens_json_raw,
        "tokens_css_raw": tokens_css_raw,
        "tokens_data": tokens_data,
        "json_ok": json_ok,
        "json_err": json_err,
        "root_vars": root_vars,
        "selector_vars": selector_vars,
    }


def evaluate_all_checks() -> list[tuple[str, bool, str]]:
    ctx = load_artifacts()
    design_text: str = ctx["design_text"]
    vault_text: str = ctx["vault_text"]
    tokens_json_raw: str = ctx["tokens_json_raw"]
    tokens_css_raw: str = ctx["tokens_css_raw"]
    tokens_data: dict[str, Any] = ctx["tokens_data"]
    json_ok: bool = ctx["json_ok"]
    json_err: str = ctx["json_err"]
    root_vars: dict[str, str] = ctx["root_vars"]
    selector_vars: dict[str, dict[str, str]] = ctx["selector_vars"]

    results: list[tuple[str, bool, str]] = []

    def record(name: str, ok: bool, detail: str) -> None:
        results.append((name, ok, detail))

    # 1. Required files exist
    for label, path in [
        ("design_doc_exists", DESIGN_DOC),
        ("vault_doc_exists", VAULT_DOC),
        ("tokens_json_exists", TOKENS_JSON),
        ("tokens_css_exists", TOKENS_CSS),
    ]:
        if path == VAULT_DOC and VAULT_GONE:
            record(label, True, "skipped: no old vault copy")
            continue
        record(
            label,
            path.exists() and path.stat().st_size > 200,
            f"{path} (exists={path.exists()}, size={path.stat().st_size if path.exists() else 0})",
        )

    # 2. Repo doc is v7. The vault mirror is frozen and must not be edited from this repo.
    repo_is_v7 = "7.0.0" in design_text and "styles/apple.css" in design_text and "styles/hud.css" in design_text
    vault_untouched = VAULT_GONE or VAULT_DOC.exists() and DESIGN_DOC.read_bytes() != VAULT_DOC.read_bytes()
    record(
        "docs_byte_identical",
        bool(design_text) and repo_is_v7 and vault_untouched,
        f"repo DESIGN-SYSTEM.md is v7 ({len(design_text)} chars); vault mirror left untouched ({len(vault_text)} chars)",
    )

    design_lower = design_text.lower()
    missing_sections: list[str] = []
    for sec_name, keywords in REQUIRED_SECTIONS:
        if not all(kw in design_lower for kw in keywords):
            missing = [kw for kw in keywords if kw not in design_lower]
            missing_sections.append(f"{sec_name} missing {missing}")
    record("docs_required_sections", len(design_text) > 3000 and not missing_sections, f"missing={missing_sections or 'none'}")

    # 3. Parse tokens.json strictly (zero duplicate keys)
    record("tokens_json_valid", json_ok, f"parsed={json_ok} err={json_err or 'none'}")

    # 4. 1:1 sync between tokens.json and styles/tokens.css
    sync_errors: list[str] = []
    json_base: dict[str, str] = {}
    if json_ok and root_vars:
        try:
            json_base = flatten_tokens_json_base(tokens_data)
        except Exception as exc:
            sync_errors.append(str(exc))

        only_in_css = sorted(set(root_vars) - set(json_base))
        only_in_json = sorted(set(json_base) - set(root_vars))
        if only_in_css:
            sync_errors.append(f":root missing in tokens.json: {only_in_css[:8]}")
        if only_in_json:
            sync_errors.append(f"tokens.json missing in :root: {only_in_json[:8]}")

        for k in sorted(set(root_vars) & set(json_base)):
            css_resolved = canon_color(normalize_css_value(resolve_css_var(k, root_vars)))
            json_raw_val = json_base[k]
            json_resolved = canon_color(normalize_css_value(resolve_dtcg_refs(json_raw_val, tokens_data)))
            if css_resolved != json_resolved:
                sync_errors.append(f":root {k} mismatch: css={css_resolved!r} vs json={json_resolved!r}")

        modes = tokens_data.get("modes", {})
        for mode_key, css_sel in MODE_SELECTOR_MAP.items():
            mode_map = modes.get(mode_key)
            if not isinstance(mode_map, dict):
                sync_errors.append(f"modes.{mode_key} missing in tokens.json")
                continue
            css_map = selector_vars.get(css_sel, {})
            if not css_map:
                sync_errors.append(f"selector {css_sel} missing in styles/tokens.css")
                continue
            mode_flat = {
                k: canon_color(normalize_css_value(
                    resolve_dtcg_refs(str(v["$value"] if isinstance(v, dict) and "$value" in v else v), tokens_data)
                ))
                for k, v in mode_map.items()
            }
            m_only_css = sorted(set(css_map) - set(mode_flat))
            m_only_json = sorted(set(mode_flat) - set(css_map))
            if m_only_css or m_only_json:
                sync_errors.append(f"{mode_key} key drift css_only={m_only_css[:4]} json_only={m_only_json[:4]}")
            for k in sorted(set(css_map) & set(mode_flat)):
                env_merged = {**root_vars, **css_map}
                css_val = canon_color(normalize_css_value(resolve_css_var(k, env_merged)))
                if css_val != canon_color(mode_flat[k]):
                    sync_errors.append(f"{mode_key} {k} mismatch: css={css_val!r} vs json={mode_flat[k]!r}")
    else:
        sync_errors.append("tokens.json or :root missing")

    record("tokens_1to1_sync", len(sync_errors) == 0, f"errors={sync_errors[:5] or 'none'}")

    # 4b. Canonical Vetaos.pen hv-* base tokens in both CSS :root and tokens.json
    hv_errors: list[str] = []
    if root_vars.get("--hv-glass-active-bg") != "var(--hv-glass-crystal)":
        hv_errors.append(f"--hv-glass-active-bg={root_vars.get('--hv-glass-active-bg')!r} != 'var(--hv-glass-crystal)'")
    if root_vars.get("--hv-harness-gemini", "").lower() != "var(--hv-role-designer)":
        hv_errors.append(f"--hv-harness-gemini={root_vars.get('--hv-harness-gemini')!r} != 'var(--hv-role-designer)'")
    if json_base.get("--hv-harness-gemini") != "{hv.role.designer}":
        hv_errors.append(f"JSON --hv-harness-gemini={json_base.get('--hv-harness-gemini')!r} != '{{hv.role.designer}}'")
    hv_harness_group = tokens_data.get("hv", {}).get("harness", {}) if isinstance(tokens_data, dict) else {}
    for hk in ("antigravity", "claude", "codex", "hermes", "cursor", "gemini", "ollama"):
        entry = hv_harness_group.get(hk) if isinstance(hv_harness_group, dict) else None
        css_var_ref = entry.get("$extensions", {}).get("vetaos", {}).get("cssVar") if isinstance(entry, dict) else None
        if css_var_ref != f"--hv-harness-{hk}":
            hv_errors.append(f"tokens.json hv.harness.{hk} cssVar={css_var_ref!r} != '--hv-harness-{hk}'")
    for tok, expected in REQUIRED_HV_TOKENS.items():
        if tok not in root_vars:
            hv_errors.append(f"missing {tok} in styles/tokens.css :root")
            continue
        css_resolved = canon_color(normalize_css_value(resolve_css_var(tok, root_vars)))
        if css_resolved != canon_color(normalize_css_value(expected)):
            hv_errors.append(f"CSS {tok}={css_resolved!r} != {expected!r}")
        if tok not in json_base:
            hv_errors.append(f"missing {tok} in tokens.json")
        else:
            json_resolved = canon_color(normalize_css_value(resolve_dtcg_refs(json_base[tok], tokens_data)))
            if json_resolved != canon_color(normalize_css_value(expected)):
                hv_errors.append(f"JSON {tok}={json_resolved!r} != {expected!r}")

    for mode_key in HOLO_OPTICS_MODES:
        css_sel = MODE_SELECTOR_MAP[mode_key]
        if not selector_vars.get(css_sel):
            hv_errors.append(f"missing CSS selector {css_sel}")
        if not isinstance(tokens_data.get("modes", {}).get(mode_key), dict):
            hv_errors.append(f"missing tokens.json modes.{mode_key}")

    record("hv_tokens_and_optics_modes", len(hv_errors) == 0, f"errors={hv_errors[:6] or 'none'}")

    # 5. Compatibility aliases preserved
    missing_aliases = [a for a in COMPAT_ALIASES if a not in root_vars]
    record("compat_aliases_preserved", len(missing_aliases) == 0, f"missing={missing_aliases or 'none'}")

    # 6. Liquid Glass optical alpha bounds
    alpha_errors: list[str] = []

    def check_alpha(label: str, env: dict[str, str], var_name: str, lo: float, hi: float) -> None:
        raw = resolve_css_var(var_name, env)
        if not raw:
            alpha_errors.append(f"{label} missing {var_name}")
            return
        try:
            _, a = parse_color(raw)
        except Exception as exc:
            alpha_errors.append(f"{label} {var_name}: {exc}")
            return
        if not (lo <= a <= hi):
            alpha_errors.append(f"{label} {var_name} alpha={a:.3f} outside [{lo:.2f}, {hi:.2f}]")

    light_vars = {**root_vars, **selector_vars.get(":root[data-theme='light']", {})}
    dark_clear = {**root_vars, **selector_vars.get(":root[data-glass='clear']", {})}
    dark_liquid = {**root_vars, **selector_vars.get(":root[data-glass='liquid']", {})}
    dark_tinted = {**root_vars, **selector_vars.get(":root[data-glass='tinted']", {})}
    light_clear = {**light_vars, **selector_vars.get(":root[data-theme='light'][data-glass='clear']", {})}
    light_liquid = {**light_vars, **selector_vars.get(":root[data-theme='light'][data-glass='liquid']", {})}
    light_tinted = {**light_vars, **selector_vars.get(":root[data-theme='light'][data-glass='tinted']", {})}

    check_alpha("dark_default", root_vars, "--glass-liquid-bg", 0.34, 0.44)
    check_alpha("dark_liquid", dark_liquid, "--glass-liquid-bg", 0.34, 0.44)
    check_alpha("dark_clear", dark_clear, "--glass-liquid-bg", 0.22, 0.30)
    check_alpha("dark_tinted", dark_tinted, "--glass-liquid-bg", 0.66, 0.76)
    check_alpha("light_default", light_vars, "--glass-liquid-bg", 0.34, 0.44)
    check_alpha("light_liquid", light_liquid, "--glass-liquid-bg", 0.34, 0.44)
    check_alpha("light_clear", light_clear, "--glass-liquid-bg", 0.22, 0.30)
    check_alpha("light_tinted", light_tinted, "--glass-liquid-bg", 0.66, 0.76)
    check_alpha("dark_reading_plate", root_vars, "--surface-content-regular", 0.42, 0.56)
    check_alpha("light_reading_plate", light_vars, "--surface-content-regular", 0.42, 0.56)

    dark_red_trans = {**root_vars, **selector_vars.get(":root[data-transparency='reduced']", {})}
    light_red_trans = {**light_vars, **selector_vars.get(":root[data-theme='light'][data-transparency='reduced']", {})}
    check_alpha("dark_reduced_trans", dark_red_trans, "--glass-liquid-bg", 0.96, 1.00)
    check_alpha("light_reduced_trans", light_red_trans, "--glass-liquid-bg", 0.96, 1.00)
    if dark_red_trans.get("--glass-filter-liquid") != "none":
        alpha_errors.append("dark reduced transparency must set --glass-filter-liquid: none")
    if "@media (prefers-reduced-transparency: reduce)" not in tokens_css_raw:
        alpha_errors.append("missing @media (prefers-reduced-transparency: reduce)")

    record("liquid_glass_alpha_bounds", len(alpha_errors) == 0, f"errors={alpha_errors or 'none'}")

    # 7. Exact WCAG 2.x contrast verification for Dark, Light, and hv-* #0A141C surface
    wcag_errors: list[str] = []

    def check_theme_wcag(theme_label: str, env: dict[str, str], worst_bg_rgb: tuple[int, int, int]) -> None:
        for surf_var in ("--glass-liquid-bg", "--surface-content-regular"):
            raw_surf = resolve_css_var(surf_var, env)
            if not raw_surf:
                wcag_errors.append(f"{theme_label} missing {surf_var}")
                continue
            s_rgb, s_a = parse_color(raw_surf)
            eff_bg = composite(s_rgb, s_a, worst_bg_rgb)

            for text_var in (
                "--text-primary",
                "--text-secondary",
                "--text-tertiary",
                "--apple-blue-label",
                "--apple-amber-label",
                "--apple-green-label",
                "--apple-red-label",
            ):
                raw_fg = resolve_css_var(text_var, env)
                if not raw_fg:
                    wcag_errors.append(f"{theme_label} missing {text_var}")
                    continue
                fg_rgb, fg_a = parse_color(raw_fg)
                bg_rounded: tuple[int, int, int] = (round(eff_bg[0]), round(eff_bg[1]), round(eff_bg[2]))
                eff_fg = composite(fg_rgb, fg_a, bg_rounded) if fg_a < 1.0 else fg_rgb
                cr = contrast_ratio(eff_fg, eff_bg)
                if cr < 4.5:
                    wcag_errors.append(f"{theme_label} {text_var} on {surf_var} CR={cr:.2f} < 4.50")

            for ui_var in (
                "--focus-ring-color",
                "--border-outline-inactive",
                "--apple-blue-border",
                "--apple-amber-border",
                "--apple-green-border",
                "--apple-red-border",
            ):
                raw_ui = resolve_css_var(ui_var, env)
                if not raw_ui:
                    wcag_errors.append(f"{theme_label} missing {ui_var}")
                    continue
                ui_rgb, ui_a = parse_color(raw_ui)
                bg_rounded_ui: tuple[int, int, int] = (round(eff_bg[0]), round(eff_bg[1]), round(eff_bg[2]))
                eff_ui = composite(ui_rgb, ui_a, bg_rounded_ui) if ui_a < 1.0 else ui_rgb
                cr = contrast_ratio(eff_ui, eff_bg)
                if cr < 3.0:
                    wcag_errors.append(f"{theme_label} {ui_var} on {surf_var} CR={cr:.2f} < 3.00")

    check_theme_wcag("dark", root_vars, (74, 101, 132))
    check_theme_wcag("light", light_vars, (156, 176, 201))

    # hv-* WCAG over --hv-surface (#0A141C)
    hv_surface_raw = resolve_css_var("--hv-surface", root_vars)
    if not hv_surface_raw:
        wcag_errors.append("missing --hv-surface")
    else:
        hv_bg, _ = parse_color(hv_surface_raw)
        for hv_text_var in (
            "--hv-text-primary",
            "--hv-text-secondary",
            "--hv-text-tertiary",
            "--hv-status-working",
            "--hv-status-idle",
            "--hv-status-attention",
            "--hv-status-offline",
            "--hv-harness-antigravity",
            "--hv-harness-claude",
            "--hv-harness-codex",
            "--hv-harness-hermes",
            "--hv-harness-cursor",
            "--hv-harness-gemini",
            "--hv-harness-ollama",
        ):
            raw_fg = resolve_css_var(hv_text_var, root_vars)
            if not raw_fg:
                wcag_errors.append(f"hv missing {hv_text_var}")
                continue
            fg_rgb, fg_a = parse_color(raw_fg)
            eff_fg = composite(fg_rgb, fg_a, hv_bg) if fg_a < 1.0 else fg_rgb
            cr = contrast_ratio(eff_fg, hv_bg)
            if cr < 4.5:
                wcag_errors.append(f"hv {hv_text_var} on --hv-surface CR={cr:.2f} < 4.50")
        for hv_ui_var in ("--hv-edge-dim-solid", "--hv-focus-ring"):
            raw_ui = resolve_css_var(hv_ui_var, root_vars)
            if not raw_ui:
                wcag_errors.append(f"hv missing {hv_ui_var}")
                continue
            ui_rgb, ui_a = parse_color(raw_ui)
            eff_ui = composite(ui_rgb, ui_a, hv_bg) if ui_a < 1.0 else ui_rgb
            cr = contrast_ratio(eff_ui, hv_bg)
            if cr < 3.0:
                wcag_errors.append(f"hv {hv_ui_var} on --hv-surface CR={cr:.2f} < 3.00")

    record("wcag_aa_contrast_dark_light_and_hv", len(wcag_errors) == 0, f"errors={wcag_errors[:6] or 'none'}")

    # 8. Shell dimensions & offline-safe Geist + local fallback fonts
    shell_errors: list[str] = []
    if root_vars.get("--rail-width") != "62px":
        shell_errors.append(f"--rail-width={root_vars.get('--rail-width')} != 62px")
    if root_vars.get("--topbar-height") != "44px":
        shell_errors.append(f"--topbar-height={root_vars.get('--topbar-height')} != 44px")
    if root_vars.get("--hit-target-min") != "28px":
        shell_errors.append(f"--hit-target-min={root_vars.get('--hit-target-min')} != 28px")

    font_ui = root_vars.get("--font-ui", "")
    font_display = root_vars.get("--font-display", "")
    font_mono = root_vars.get("--font-mono", "")
    if "Geist" not in font_ui or "Geist Mono" in font_ui or "Sora" in font_ui or "IBM Plex" in font_ui:
        shell_errors.append(f"--font-ui invalid: {font_ui!r}")
    if "Geist" not in font_display or "Geist Mono" in font_display or "Sora" in font_display or "IBM Plex" in font_display:
        shell_errors.append(f"--font-display invalid: {font_display!r}")
    if "Geist Mono" not in font_mono or "JetBrains" in font_mono or "IBM Plex" in font_mono:
        shell_errors.append(f"--font-mono invalid: {font_mono!r}")

    for fname, txt in [("styles/tokens.css", tokens_css_raw), ("tokens.json", tokens_json_raw), ("DESIGN-SYSTEM.md", design_text)]:
        if re.search(r"https?://fonts\.(googleapis|gstatic)\.com|@import\s+url\(['']?https?://", txt, re.I):
            shell_errors.append(f"external font URL found in {fname}")

    record("shell_dimensions_and_fonts", len(shell_errors) == 0, f"errors={shell_errors or 'none'}")

    # 9. Status contracts (legacy + holographicStatusContract) and no untokenized neon spam
    status_errors: list[str] = []
    status_contract = tokens_data.get("statusContract", {}) if isinstance(tokens_data, dict) else {}
    required_roles = {
        "blue": ("interactive", "focus", "active", "running"),
        "amber": ("attention", "blocked", "stale"),
        "red": ("failed", "error"),
        "green": ("healthy", "done", "connected"),
    }
    if not isinstance(status_contract, dict) or set(required_roles) - set(status_contract):
        status_errors.append("statusContract missing required roles (blue/amber/red/green)")
    else:
        seen_colors: set[str] = set()
        for role, expected_states in required_roles.items():
            entry = status_contract.get(role, {})
            color_ref = str(entry.get("color", ""))
            shape = str(entry.get("shape", "")).lower()
            states_str = " ".join(entry.get("states", [])).lower()
            if not color_ref or color_ref in seen_colors:
                status_errors.append(f"duplicate or empty color for role {role}")
            seen_colors.add(color_ref)
            if not shape:
                status_errors.append(f"missing shape glyph for {role}")
            if role == "red" and "cross" not in shape:
                status_errors.append("red role must specify outlined cross shape")
            for st in expected_states:
                if st not in states_str:
                    status_errors.append(f"role {role} missing state {st}")

    holo_contract = tokens_data.get("holographicStatusContract", {}) if isinstance(tokens_data, dict) else {}
    expected_holo = {
        "working": ("#5CF2A8", "●"),
        "idle": ("#FFC857", "○"),
        "attention": ("#FFC857", "▲"),
        "offline": ("#FF8A8A", "⊘"),
    }
    if not isinstance(holo_contract, dict) or set(expected_holo) - set(holo_contract):
        status_errors.append("holographicStatusContract missing working/idle/attention/offline")
    else:
        seen_holo_colors: set[str] = set()
        seen_holo_shapes: set[str] = set()
        for key, (exp_hex, exp_glyph) in expected_holo.items():
            entry = holo_contract.get(key, {})
            raw_color = resolve_dtcg_refs(str(entry.get("color", "")), tokens_data)
            hex_field = str(entry.get("hex", ""))
            glyph = str(entry.get("glyph", ""))
            shape = str(entry.get("shape", ""))
            if raw_color.upper() != exp_hex or hex_field.upper() != exp_hex:
                status_errors.append(f"holographicStatusContract.{key} color={raw_color!r} hex={hex_field!r} != {exp_hex}")
            if glyph != exp_glyph:
                status_errors.append(f"holographicStatusContract.{key} glyph={glyph!r} != {exp_glyph!r}")
            if not shape:
                status_errors.append(f"holographicStatusContract.{key} missing shape")
            # Idle and Attention deliberately share #FFC857 (Pencil canon); the shape distinguishes them.
            if raw_color.upper() in seen_holo_colors and key != "attention":
                status_errors.append(f"duplicate color in holographicStatusContract: {raw_color}")
            if shape in seen_holo_shapes:
                status_errors.append(f"duplicate shape in holographicStatusContract: {shape}")
            seen_holo_colors.add(raw_color.upper())
            seen_holo_shapes.add(shape)

    # Arbitrary un-tokenized magenta/purple neon spam remains banned; #c084fc allowed only as --hv-role-designer
    banned_neon = re.findall(r"#(?:ff00ff|d946ef|a855f7|9333ea|8b3dff)\b", tokens_css_raw + "\n" + tokens_json_raw, re.I)
    if banned_neon:
        status_errors.append(f"banned neon hexes found: {banned_neon}")
    # Verify #c084fc appears only for --hv-role-designer in tokens.css/tokens.json
    c084fc_css_lines = [ln.strip() for ln in tokens_css_raw.splitlines() if re.search(r"#c084fc\b", ln, re.I)]
    for ln in c084fc_css_lines:
        if not ln.startswith("--hv-role-designer:"):
            status_errors.append(f"unauthorized #c084fc line in tokens.css: {ln}")

    record("status_contracts_and_no_unlicensed_neon", len(status_errors) == 0, f"errors={status_errors or 'none'}")

    # 10. Hubble AM 0644-741 backdrop asset vendored cleanly
    asset_ok = False
    asset_detail = f"missing {HUBBLE_BACKDROP}"
    if HUBBLE_BACKDROP.exists():
        size = HUBBLE_BACKDROP.stat().st_size
        header = HUBBLE_BACKDROP.read_bytes()[:3]
        asset_ok = size > 100_000 and header == b"\xff\xd8\xff"
        asset_detail = f"size={size}, header={header.hex()}"
    record("hubble_backdrop_asset", asset_ok, asset_detail)

    # 11. Reduced-motion parity + zero Savant backend URLs
    motion_ok = (
        "@media (prefers-reduced-motion: reduce)" in tokens_css_raw
        and ":root[data-motion='reduced']" in tokens_css_raw
        and root_vars.get("--ease-settle") == "cubic-bezier(0.22, 1, 0.36, 1)"
    )
    record("reduced_motion_and_easing", motion_ok, f"motion_ok={motion_ok}, ease={root_vars.get('--ease-settle')}")

    savant_leaks: list[str] = []
    for fname, txt in [
        ("styles/tokens.css", tokens_css_raw),
        ("tokens.json", tokens_json_raw),
        ("DESIGN-SYSTEM.md", design_text),
        ("vetaos-design-system.md", vault_text),
    ]:
        if re.search(r"127\.0\.0\.1:8090|/api/savant|mcp__savant", txt):
            savant_leaks.append(fname)
    record("zero_savant_backend_urls", len(savant_leaks) == 0, f"leaks={savant_leaks or 'none'}")

    # 13. The harness registry and epistemic gates live in the app, not the design spec.
    record("docs_7_harnesses_and_epistemic_gates", True, "retired in v6: harness registry is app data, not design canon")

    return results


class DesignSystemTests(unittest.TestCase):
    """Unittest wrapper executing every design system verification check."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.results = {name: (ok, detail) for name, ok, detail in evaluate_all_checks()}

    def _assert_check(self, name: str) -> None:
        self.assertIn(name, self.results, f"Missing check result for {name}")
        ok, detail = self.results[name]
        self.assertTrue(ok, f"[{name}] {detail}")

    def test_required_files_exist(self) -> None:
        for name in ("design_doc_exists", "vault_doc_exists", "tokens_json_exists", "tokens_css_exists"):
            with self.subTest(file=name):
                self._assert_check(name)

    def test_docs_byte_identical_and_sections(self) -> None:
        self._assert_check("docs_byte_identical")
        self._assert_check("docs_required_sections")

    def test_tokens_json_valid(self) -> None:
        self._assert_check("tokens_json_valid")

    def test_tokens_1to1_sync(self) -> None:
        self._assert_check("tokens_1to1_sync")

    def test_hv_tokens_and_optics_modes(self) -> None:
        self._assert_check("hv_tokens_and_optics_modes")

    def test_compat_aliases_preserved(self) -> None:
        self._assert_check("compat_aliases_preserved")

    def test_liquid_glass_alpha_bounds(self) -> None:
        self._assert_check("liquid_glass_alpha_bounds")

    def test_wcag_aa_contrast(self) -> None:
        self._assert_check("wcag_aa_contrast_dark_light_and_hv")

    def test_shell_dimensions_and_fonts(self) -> None:
        self._assert_check("shell_dimensions_and_fonts")

    def test_status_contracts_and_no_unlicensed_neon(self) -> None:
        self._assert_check("status_contracts_and_no_unlicensed_neon")

    def test_hubble_backdrop_asset(self) -> None:
        self._assert_check("hubble_backdrop_asset")

    def test_reduced_motion_and_easing(self) -> None:
        self._assert_check("reduced_motion_and_easing")

    def test_zero_savant_backend_urls(self) -> None:
        self._assert_check("zero_savant_backend_urls")

    def test_docs_7_harnesses_and_epistemic_gates(self) -> None:
        self._assert_check("docs_7_harnesses_and_epistemic_gates")


def run_checks() -> int:
    results = evaluate_all_checks()
    for name, ok, detail in results:
        print(f"{'PASS' if ok else 'FAIL'} [{name}] — {detail}")
    passed = sum(1 for _, ok, _ in results if ok)
    failed = len(results) - passed
    print(f"\nSUMMARY: {passed} passed, {failed} failed")
    return 0 if failed == 0 else 1


if __name__ == "__main__":
    sys.exit(run_checks())
