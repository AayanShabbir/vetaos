"""HTTP client for the engine runner routes (standard library only)."""
import json
import urllib.error
import urllib.request

MAX_BODY_BYTES = 262144


class NetworkError(Exception):
    pass


def encode_body(payload: dict) -> bytes:
    try:
        return json.dumps(payload, ensure_ascii=False).encode("utf-8")
    except UnicodeEncodeError:
        return json.dumps(payload, ensure_ascii=True).encode("utf-8")


def split_event_data(text: str, limit: int = 8192):
    """Split one log line into chunks of at most `limit` UTF-8 bytes."""
    if text == "":
        return [""]
    chunks = []
    current = []
    size = 0
    for char in text:
        width = len(char.encode("utf-8"))
        if size + width > limit and current:
            chunks.append("".join(current))
            current = []
            size = 0
        current.append(char)
        size += width
    if current:
        chunks.append("".join(current))
    return chunks


class EngineClient:
    def __init__(self, base_url: str, token: str, timeout: float = 5.0):
        self.base_url = base_url.rstrip("/")
        self.token = token
        self.timeout = timeout

    def _post(self, path: str, payload: dict):
        body = encode_body(payload)
        request = urllib.request.Request(
            self.base_url + path,
            data=body,
            method="POST",
            headers={
                "Authorization": f"Bearer {self.token}",
                "Content-Type": "application/json",
                "Content-Length": str(len(body)),
            },
        )
        try:
            with urllib.request.urlopen(request, timeout=self.timeout) as response:
                raw = response.read().decode("utf-8", "replace")
                try:
                    return response.status, (json.loads(raw) if raw else {})
                except ValueError:
                    return response.status, raw[:500]
        except urllib.error.HTTPError as exc:
            try:
                text = exc.read().decode("utf-8", "replace")[:500]
            except OSError:
                text = ""
            return exc.code, text
        except (urllib.error.URLError, OSError, TimeoutError) as exc:
            raise NetworkError(f"{type(exc).__name__}: {exc}") from exc

    def claim(self, runner_id: str, allow_child: bool, allow_lead: bool):
        return self._post(
            "/runner/v1/claim",
            {"runner_id": runner_id, "allow_child": allow_child, "allow_lead": allow_lead},
        )

    def heartbeat(self, runner_id: str, runs, accounts=None):
        payload = {
            "runner_id": runner_id,
            "runs": [{"run_id": r, "container": c} for r, c in runs],
        }
        if accounts is not None:
            payload["accounts"] = accounts
        return self._post("/runner/v1/heartbeat", payload)

    def events(self, run_id: str, runner_id: str, events):
        return self._post(
            f"/runner/v1/runs/{run_id}/events",
            {"runner_id": runner_id, "events": [{"type": t, "data": d} for t, d in events]},
        )

    def finish(self, run_id: str, payload: dict):
        return self._post(f"/runner/v1/runs/{run_id}/finish", payload)
