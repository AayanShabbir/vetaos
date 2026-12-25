#!/usr/bin/env python3
"""Planted cases for scripts/check-public.sh. Run: python3 scripts/pages/test_check_public.py

Every planted value is put together while the test runs, so this public file holds no path, address or token.
"""
import base64
import json
import os
import pathlib
import struct
import subprocess
import tempfile
import unittest
import zlib

SCRIPT = pathlib.Path(__file__).resolve().parents[1] / "check-public.sh"

HOME = "/" + "Users/somebody/notes"
LINUX_HOME = "/" + "home/somebody/notes"
MAIL = "somebody" + "@" + "mail-host.dev"
TOKEN = "ghp" + "_" + "a1B2" * 9
JWT = "eyJ" + "hbGciOiJI" + ".eyJ" + "zdWIiOiIx" + ".abc"


def ip(*parts):
    return ".".join(map(str, parts))


def png(kind, block):
    return b"\x89PNG\r\n\x1a\n" + struct.pack(">I4s", len(block), kind) + block + bytes(4)


def run(files, links=(), words=""):
    with tempfile.TemporaryDirectory() as folder:
        root = pathlib.Path(folder) / "site"
        root.mkdir()
        for name, data in files.items():
            path = root / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(data if isinstance(data, bytes) else data.encode())
        for name, target in links:
            (root / name).symlink_to(target)
        done = subprocess.run(["bash", str(SCRIPT), str(root)], capture_output=True, text=True,
                              env={**os.environ, "VETA_PRIVATE_WORDS": words})
        return done.returncode, done.stdout + done.stderr


class CheckPublic(unittest.TestCase):
    def test_planted_cases_fail_and_stay_masked(self):
        noise = bytes(range(256)) * 4
        cases = {
            "mac home": ("a.js", f'x="{HOME}"', HOME),
            "linux home": ("a.js", f'x="{LINUX_HOME}"', LINUX_HOME),
            "home behind dots": ("a.js", f"../../..{LINUX_HOME}", LINUX_HOME),
            "home as file address": ("a.html", f"file://{HOME}", HOME),
            "home after an escaped line end": ("a.js", f'"text\\n{LINUX_HOME}"', LINUX_HOME),
            "home with escaped slashes": ("a.json", HOME.replace("/", "\\/"), HOME),
            "home with unicode escapes": ("a.js", HOME.replace("/", "\\u002f"), HOME),
            "home in percent code": ("a.html", HOME.replace("/", "%2F"), HOME),
            "windows home": ("a.js", "C:" + "\\\\Users\\\\somebody\\\\x", "somebody"),
            "root home": ("a.css", "/* /" + "root/.config */", "root/.config"),
            "short home": ("a.js", "'~" + "/.config/x'", "/.config/x"),
            "home variable": ("a.yml", "- ${" + "HOME}/notes/a", "/notes/a"),
            "longer than a known path": ("a.js", "~" + "/veta-ops/engine.env.bak", "veta-ops"),
            "ten net": ("a.js", f"http://{ip(10, 1, 2, 3)}:8474", ip(10, 1, 2, 3)),
            "home net": ("a.js", ip(192, 168, 1, 20), ip(192, 168, 1, 20)),
            "172 net": ("a.js", ip(172, 20, 0, 5), ip(172, 20, 0, 5)),
            "shared net": ("a.js", ip(100, 101, 102, 103), ip(100, 101, 102, 103)),
            "link local": ("a.js", ip(169, 254, 1, 1), ip(169, 254, 1, 1)),
            "ipv6 private": ("a.js", "[" + "fd7a" + ":115c:a1e0::1]", "115c:a1e0"),
            "tail net name": ("a.js", "box.tail1234" + ".ts.net", "box.tail1234"),
            "local host name": ("a.js", "http://my-box" + ".local:80/x", "my-box"),
            "e-mail": ("a.html", MAIL, MAIL),
            "e-mail in percent code": ("a.html", MAIL.replace("@", "%40"), MAIL),
            "token": ("a.js", TOKEN, TOKEN),
            "web token": ("a.js", JWT, JWT),
            "bearer": ("a.js", "Authorization: Bearer " + "a1b2c3d4" * 3, "a1b2c3d4"),
            "named key": ("a.js", 'api' + 'Key:"' + "k3y9" * 5 + '"', "k3y9k3y9"),
            "key in an env file": ("a.txt", "API" + "_KEY=" + "hunter2" * 2 + "abc\nNEXT=1", "hunter2"),
            "password in yaml": ("a.yml", "pass" + "word: " + "hunter2" * 2 + "abc", "hunter2"),
            "password with signs": ("a.yml", "db_pass" + "word: h!nter2#" + "hunter$x", "h!nter2"),
            "quoted password with signs": ("a.js", "pass" + "word:'h!nter2#" + "hunter$x'", "h!nter2"),
            "password in address": ("a.js", "postgres://me:" + "pw12@db/x", "pw12"),
            "private key": ("a.txt", "-----BEGIN " + "OPENSSH PRIVATE KEY-----", "OPENSSH"),
            "source map": ("a.js.map", json.dumps({"version": 3, "sources": [HOME + "/a.ts"], "mappings": ""}), HOME),
            "source text in a map": ("a.js.map", json.dumps({"sourcesContent": [f"// {MAIL}\n"]}), MAIL),
            "map inside the script": (
                "a.js",
                "//# sourceMappingURL=data:application/json;base64,"
                + base64.b64encode(json.dumps({"sources": [HOME]}).encode()).decode(),
                HOME,
            ),
            "text in a picture": ("a.png", noise + f"Comment {HOME}".encode() + noise, HOME),
            "wide text in a picture": ("a.jpg", noise + HOME.encode("utf-16-le") + noise, HOME),
            "packed text in a picture": ("a.png", png(b"zTXt", b"Comment\0\0" + zlib.compress(HOME.encode())), HOME),
            "packed wide text in a picture": (
                "a.png", png(b"iTXt", b"XML\0\1\0\0\0" + zlib.compress(MAIL.encode())), MAIL),
            "broken packed text": ("a.png", png(b"zTXt", b"Comment\0\0not packed"), None),
            "file name": (f"copy-{MAIL}.txt", "x", MAIL),
            "file name in percent code": (f"copy-{MAIL.replace('@', '%40')}.txt", "x", "mail-host"),
            "folder name": (f"{TOKEN}/a.txt", "x", TOKEN),
            "folder name with a find inside": (f"{TOKEN}/a.txt", MAIL, TOKEN),
            "long file name": ("long-" * 14 + TOKEN + ".txt", "x", TOKEN[:12]),
            "hidden file": (".cache/a", MAIL, MAIL),
            "packed file": ("a.js.gz", b"\x1f\x8b", None),
            "packed file with another name": ("a.bin", b"\x1f\x8b\x08\0", None),
        }
        for name, (path, data, secret) in cases.items():
            with self.subTest(name):
                code, out = run({"index.html": "<p>ok</p>", path: data})
                self.assertEqual(code, 1, out)
                if secret:
                    self.assertNotIn(secret, out, "the find must be masked")

    def test_a_find_shows_kind_place_and_length_but_no_part_of_the_value(self):
        _, out = run({"a.js.map": "\n  " + HOME, f"copy-{MAIL}.txt": "x"})
        self.assertIn(f"a.js.map (source map):2:3: home-folder path ({len('/Users/' + 'somebody')} characters)", out)
        self.assertRegex(out, r"(?m)^\[masked\]\.?\w*: e-mail address in the name \(\d+ characters\)$")
        for part in ("some", "copy", "/Us"):
            self.assertNotIn(part, out)

    def test_a_name_cannot_write_its_own_log_line(self):
        _, out = run({"a\n::error::x/b.txt": MAIL})
        self.assertNotIn("\n::error", out)

    def test_private_words_of_the_owner(self):
        site = {"a.js": "room:`S2 103`,who:`Some Body`", "somebody-else.js": "S2 1034"}
        self.assertEqual(run(site)[0], 0)
        code, out = run(site, words="s2 103\n\n  Some Body \n")
        self.assertEqual(code, 1)
        self.assertEqual(out.count("private word"), 2, out)
        self.assertNotIn("S2", out)
        self.assertNotIn("Body", out)

    def test_a_link_fails(self):
        self.assertEqual(run({"index.html": "x"}, [("l", "/etc/hostname")])[0], 1)
        self.assertEqual(run({"index.html": "x"}, [("d", "/etc")])[0], 1)

    def test_ordinary_site_passes(self):
        code, out = run(
            {
                "index.html": '<a href="/vetaos/home/x">Home</a> someone@example.com git@github.com:a/b.git',
                "a.js": "a.local;this.internal;fetch('http://127.0.0.1:8474');v='1.10.2.33';t=ip('172.32.0.1');"
                'img="logo@2x.png";three="three@1.2.3-beta.rc";token:"not set";password:""'
                ";tokenCount=n.total;secret=makeSecretNumber12(a);token:e.tokens,apiKeyLabel:x1",
                "a.yml": 'image: "python@sha256:' + "0a1b" * 16 + '"\nhosts: "host.docker.internal:host-gateway"'
                "\nPASSWORD=${PG_PASSWORD_FILE_1}\ntoken: not-reported-yet",
                "a.js.map": '{"version":3,"sources":["../../src/a.ts"],"mappings":"AAAA"}',
                "a.png": bytes(range(256)) * 50,
            }
        )
        self.assertEqual(code, 0, out)

    def test_nothing_to_check_is_not_a_pass(self):
        self.assertEqual(run({})[0], 2)
        self.assertEqual(subprocess.run(["bash", str(SCRIPT)], capture_output=True).returncode, 2)
        self.assertEqual(subprocess.run(["bash", str(SCRIPT), "/no/such/dir"], capture_output=True).returncode, 2)


if __name__ == "__main__":
    unittest.main()
