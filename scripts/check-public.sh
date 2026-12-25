#!/usr/bin/env bash
# Fails when a built site holds something private: a home-folder path, a private network address,
# an e-mail address or a token-like string. It also looks into source maps, embedded base64 data,
# file names and readable text inside pictures and models. Finds are shown masked: CI logs are public.
#   scripts/check-public.sh <dir>     exit 0 clean, 1 something found, 2 cannot check
set -euo pipefail

if [ "$#" -ne 1 ] || [ ! -d "$1" ]; then
  echo "usage: scripts/check-public.sh <dir>" >&2
  exit 2
fi

exec python3 - "$1" <<'PY'
import base64, binascii, html, os, re, sys
from urllib.parse import unquote

ROOT = sys.argv[1]
I = re.I
RULES = [
    ("home-folder path", re.compile(r"/Users/[^\s/\"'`<>\\]+|(?<![\w-])/home/[^\s/\"'`<>\\]+|(?<![\w-])/root/[\w.]+|/var/folders/\w+")),
    ("home-folder path", re.compile(r"\b[a-z]:[\\/]+Users[\\/]+[^\s\\/\"'`<>]+", I)),
    ("home-folder path", re.compile(r"(?<![\w)\]])~/[\w.][\w./-]*|\$\{?HOME\}?/[\w.][\w./-]*")),
    ("private network address", re.compile(
        r"(?<![\d.])(?:10\.\d{1,3}|192\.168|172\.(?:1[6-9]|2\d|3[01])|169\.254"
        r"|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7]))\.\d{1,3}\.\d{1,3}(?![\d.]*\d)")),
    ("private network address", re.compile(r"(?<![\w:])(?:f[cd][0-9a-f]{2}:(?:[0-9a-f]{0,4}:){1,6}[0-9a-f]{0,4}|fe80::[0-9a-f:]+)", I)),
    ("private host name", re.compile(r"\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.ts\.net\b", I)),
    # Only in an address or a whole string: minified code is full of names such as a.local and this.internal.
    ("private host name", re.compile(
        r"(?:://|@)(?:[\w-]+\.)+(?:local|lan|internal|home\.arpa)\b"
        r"|[\"'`](?:[\w-]+\.)+(?:local|lan|internal|home\.arpa)(?::\d+)?(?:/[^\"'`]*)?[\"'`]", I)),
    ("token-like string", re.compile(
        r"\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_\w{20,}|glpat-[\w-]{16,}|sk-[\w-]{20,}|[sr]k_live_\w{16,}"
        r"|pplx-\w{20,}|xai-\w{20,}|gsk_\w{20,}|hf_[A-Za-z0-9]{20,}|npm_[A-Za-z0-9]{30,}|xox[abeprs]-[\w-]{10,}"
        r"|A(?:KIA|SIA)[A-Z0-9]{16}|AIza[\w-]{30,}|ya29\.[\w-]{20,}|tskey-[\w-]{10,}"
        r"|eyJ[\w-]{8,}\.eyJ[\w-]{8,}\.[\w-]*)")),
    ("private key", re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY")),
    ("token-like string", re.compile(r"\bBearer\s+(?=[\w.~+/-]*\d)[\w.~+/-]{16,}", I)),
    ("password in an address", re.compile(r"\b[a-z][a-z\d+.-]*://[^\s/:@\"'`<>]+:[^\s/@\"'`<>$]+@", I)),
    # A key or password with a value of 16 or more characters that has both letters and digits.
    ("token-like string", re.compile(
        r"(?:api[_-]?key|secret|token|passw(?:or)?d|credential)[\w-]{0,20}[\"'`]?\s*[:=]\s*[\"'`]"
        r"(?=[^\"'`\s]*\d)(?=[^\"'`\s]*[a-z])[\w.~+/=-]{16,}[\"'`]", I)),
]
# Already on the System page and in the public repo; they name no person. Exact strings only.
KNOWN = {"~/veta-ops/engine.env", "${HOME}/veta-ops/engine.env"}
EMAIL = re.compile(r"[\w.+%-]+@([a-z\d-]+(?:\.[a-z\d-]+)*\.([a-z]{2,24}))\b", I | re.A)
EMAIL_IN_BINARY = re.compile(r"[\w.+-]{3,}@([a-z\d-]{3,}(?:\.[a-z\d-]+)*\.([a-z]{2,6}))\b", re.A)
NOT_A_MAIL_ENDING = {"png", "jpg", "jpeg", "webp", "svg", "gif", "avif", "css", "js", "mjs", "ts", "tsx", "json"}
EXAMPLE_HOST = re.compile(r"(?:^|\.)(?:example\.(?:com|org|net)|example|test|invalid)$", I)
ARCHIVES = (".gz", ".br", ".zst", ".zip", ".tgz", ".tar", ".7z")
DATA_URL = re.compile(r"base64,([A-Za-z0-9+/]{16,}={0,2})")
finds = {}


def mask(text):
    text = text.strip("\"'`")
    return f"{text[:4]}... ({len(text)} characters)"


def note(kind, where, text):
    if text in KNOWN:
        return
    finds.setdefault((kind, where, mask(text)), None)


def plain(text):
    """The same text with the common ways of writing a character undone, so an escaped path is still seen."""
    text = re.sub(r"\\u\{?([0-9a-fA-F]{4})\}?|\\x([0-9a-fA-F]{2})", lambda m: chr(int(m[1] or m[2], 16)), text)
    text = re.sub(r"\\+[nrt](?=[/~\W]|[\w.+-]+@)", " ", text).replace("\\/", "/")
    return html.unescape(unquote(text, errors="replace"))


def scan(text, where, binary=False, depth=0):
    for version in dict.fromkeys((text, plain(text))):
        def at(match):
            return where if binary else f"{where}:{version.count(chr(10), 0, match.start()) + 1}"
        for kind, rule in RULES:
            for m in rule.finditer(version):
                note(kind, at(m), m[0])
        for m in (EMAIL_IN_BINARY if binary else EMAIL).finditer(version):
            name = m[0].split("@")[0]
            if m[2].lower() in NOT_A_MAIL_ENDING or EXAMPLE_HOST.search(m[1]) or re.match(r"\d+\.\d", m[1]) or name == "git":
                continue
            note("e-mail address", at(m), m[0])
    if depth < 3:
        for m in DATA_URL.finditer(text):
            try:
                scan_bytes(base64.b64decode(m[1] + "=" * (-len(m[1]) % 4)), f"{where} (embedded data)", depth + 1)
            except (binascii.Error, ValueError):
                note("embedded data that cannot be read", where, m[1])


def scan_bytes(data, where, depth=0):
    try:
        if b"\0" in data:
            raise ValueError
        scan(data.decode("utf-8"), where, depth=depth)
    except ValueError:
        runs = [r.decode("ascii") for r in re.findall(rb"[\x20-\x7e]{12,}", data)]
        runs += [r.replace(b"\0", b"").decode("ascii") for r in re.findall(rb"(?:[\x20-\x7e]\0){8,}", data)]
        scan("\n".join(runs), where, binary=True, depth=depth)


def stop(error):
    print(f"check-public: cannot read {error.filename}", file=sys.stderr)
    sys.exit(2)


count = 0
for folder, folders, files in os.walk(ROOT, onerror=stop):
    folders.sort()
    for name in sorted(files) + [d for d in folders if os.path.islink(os.path.join(folder, d))]:
        path = os.path.join(folder, name)
        where = os.path.relpath(path, ROOT)
        scan("/" + where, f"file name {where if len(where) < 60 else where[:60]}", binary=True)
        if os.path.islink(path):
            note("link to another place", where, os.readlink(path))
            continue
        if name.lower().endswith(ARCHIVES):
            note("packed file that cannot be checked", where, name)
        count += 1
        try:
            with open(path, "rb") as handle:
                scan_bytes(handle.read(), where + (" (source map)" if name.endswith(".map") else ""))
        except OSError as error:
            stop(error)

if count == 0:
    print("check-public: the folder is empty, nothing was checked", file=sys.stderr)
    sys.exit(2)
for kind, where, text in list(finds)[:50]:
    print(f"{where}: {kind}: {text}", file=sys.stderr)
if finds:
    print(f"check-public: FAILED, {len(finds)} finds in {count} files", file=sys.stderr)
    sys.exit(1)
print(f"check-public: ok, {count} files, nothing private found")
PY
