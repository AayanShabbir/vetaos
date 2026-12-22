"""Slice D2, ruling "D2, one finish body" (runner side).

The engine refuses a request body over 262,144 bytes (api.py, unchanged). A patch (at most 200 KiB) and a report that
fit alone can be too large together, and json.dumps with its default turns every non-ASCII character into a 6-byte
\\uXXXX escape. Rule: the runner sends the finish body as plain UTF-8 and measures the encoded body before it sends it.

Interface (decided in the D2 repair brief 2, binding for the builder):
  veta_runner.engine.MAX_BODY_BYTES == 262144
  veta_runner.engine.encode_body(payload) -> bytes      json, ensure_ascii=False, UTF-8; EngineClient._post sends exactly these bytes
  Runner._finish_until_done: when len(encode_body(payload)) > MAX_BODY_BYTES it sends ONE finish: failed, patch None,
      patch_sha256 None, no report, code `patch_too_large` if the body without the report is still too large, else
      `report_too_large`. It never sends the oversized body.
"""
import json
import types

import pytest

from veta_runner import engine as engine_client
from veta_runner import lifecycle
from veta_runner.config import Config


def _runner(tmp_path):
    runner = lifecycle.Runner(Config(
        engine_url="http://127.0.0.1:1", token="x", modules_dir=str(tmp_path / "modules"),
        state_dir=str(tmp_path / "state"), repo_base=str(tmp_path)))
    seen = []

    def finish(_self, run_id, payload):
        seen.append(dict(payload))
        return 200, {}

    runner.client = type("Client", (), {"finish": finish})()
    return runner, seen


def _run():
    return types.SimpleNamespace(run_id="r", forgotten=False, terminal_handled=False)


def test_d2x_the_body_limit_is_the_one_of_the_engine():
    assert engine_client.MAX_BODY_BYTES == 262144


def test_d2x_the_finish_body_is_plain_utf8_without_escapes():
    body = engine_client.encode_body({"patch": "café 日本語 😀\n", "n": 1})
    assert b"\\u" not in body and "日本語".encode("utf-8") in body
    assert json.loads(body) == {"patch": "café 日本語 😀\n", "n": 1}


def test_d2x_the_client_sends_exactly_the_encoded_bytes(monkeypatch):
    sent = []

    class Response:
        status = 200

        def __enter__(self):
            return self

        def __exit__(self, *exc):
            return False

        def read(self):
            return b"{}"

    def fake_urlopen(request, timeout=None):
        sent.append((request.data, request.get_header("Content-length")))
        return Response()

    monkeypatch.setattr(engine_client.urllib.request, "urlopen", fake_urlopen)
    payload = {"runner_id": "r", "patch": "日本語\n" * 1000}
    engine_client.EngineClient("http://engine.test", "t").finish("run-1", payload)
    body, length = sent[0]
    assert body == engine_client.encode_body(payload) and length == str(len(body))


def test_d2x_a_patch_and_a_report_that_fit_alone_but_not_together_end_as_report_too_large(tmp_path):
    runner, seen = _runner(tmp_path)
    patch, report = "+" + "a" * 150_000 + "\n", "r" * 150_000
    for alone in ({"patch": patch}, {"report": report}):
        assert len(engine_client.encode_body(alone)) < engine_client.MAX_BODY_BYTES
    runner._finish_until_done(_run(), "succeeded", None, 0, patch, "a" * 64, report=report)
    assert len(seen) == 1, [list(p) for p in seen]
    sent = seen[0]
    assert (sent["outcome"], sent["code"]) == ("failed", "report_too_large")
    assert sent["patch"] is None and sent["patch_sha256"] is None and "report" not in sent
    assert len(engine_client.encode_body(sent)) < 1000


def test_d2x_a_patch_that_is_too_large_by_itself_in_the_body_ends_as_patch_too_large(tmp_path):
    runner, seen = _runner(tmp_path)
    patch = "\n" * 150_000  # 150,000 bytes, but every newline is two bytes in JSON
    runner._finish_until_done(_run(), "succeeded", None, 0, patch, "a" * 64, report="small")
    assert len(seen) == 1 and (seen[0]["outcome"], seen[0]["code"]) == ("failed", "patch_too_large")
    assert seen[0]["patch"] is None and "report" not in seen[0]


def test_d2x_a_report_that_is_too_large_alone_ends_as_report_too_large(tmp_path):
    runner, seen = _runner(tmp_path)
    runner._finish_until_done(_run(), "succeeded", None, 0, None, None, report="r" * 262_100)
    assert len(seen) == 1 and (seen[0]["outcome"], seen[0]["code"]) == ("failed", "report_too_large")
    assert "report" not in seen[0]


@pytest.mark.parametrize("patch", ["日本語" * 20_000, "x" * 100_000])
def test_d2x_a_body_that_fits_is_sent_unchanged(tmp_path, patch):
    runner, seen = _runner(tmp_path)
    assert len(patch.encode("utf-8")) < 200 * 1024
    runner._finish_until_done(_run(), "succeeded", None, 0, patch, "a" * 64, report="ok")
    assert len(seen) == 1 and seen[0]["patch"] == patch and seen[0]["report"] == "ok"
    assert seen[0]["outcome"] == "succeeded"
