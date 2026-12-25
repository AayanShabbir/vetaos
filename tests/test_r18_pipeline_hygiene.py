"""Pipeline refinement keeps engine color, motion, and scoped no-blur rules."""
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parent.parent
FOLDER = ROOT / 'web' / 'src' / 'stations' / 'engine' / 'pipelines'


def _extract_blocks(css_text: str) -> list[tuple[str, str]]:
    blocks: list[tuple[str, str]] = []
    i = 0
    n = len(css_text)
    while i < n:
        brace = css_text.find('{', i)
        if brace == -1:
            break
        sel = css_text[i:brace].strip()
        depth = 1
        j = brace + 1
        while j < n and depth > 0:
            if css_text[j] == '{':
                depth += 1
            elif css_text[j] == '}':
                depth -= 1
            j += 1
        body = css_text[brace + 1 : j - 1]
        if sel.startswith('@media') or sel.startswith('@supports'):
            blocks.extend(_extract_blocks(body))
        else:
            blocks.append((sel, body))
        i = j
    return blocks


def test_pipeline_css_uses_token_colors_and_respects_motion():
    sheets = sorted(FOLDER.rglob('*.module.css'))
    assert len(sheets) >= 6, 'the styles of Pipelines moved: point FOLDER at them'
    text = '\n'.join(re.sub(r'/\*.*?\*/', '', sheet.read_text(encoding='utf-8'), flags=re.S) for sheet in sheets)
    assert not re.findall(r'#[0-9a-fA-F]{3,8}\b|\brgba?\s*\(', text, flags=re.I)
    assert 'var(--hv-accent)' in text
    assert '@media (prefers-reduced-motion: reduce)' in text
    assert ':focus-visible' in text
    # The --hv-chamfer-* cuts are gone from here: a corner is square, or the panel cut of the design system.
    assert set(re.findall(r'border-radius:\s*([^;]+);', text)) <= {'0', 'var(--cut-panel)'}

    blocks = _extract_blocks(text)
    for name in ('.node', '.edge', '.run', '.bar'):
        assert any(re.search(re.escape(name) + r'\b', sel) for sel, _ in blocks), f'Expected rules for {name}'
    for sel, body in blocks:
        assert 'backdrop-filter' not in body, f'Forbidden backdrop-filter on {sel}'
