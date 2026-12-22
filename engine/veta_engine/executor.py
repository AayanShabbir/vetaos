import json
import math
import threading
import time
import uuid
from dataclasses import dataclass
from typing import Any, Dict, List, Literal, Optional, Protocol

from veta_engine.protocol import ProtocolRecord, ProtocolTask, PreExecutionValidationError


@dataclass(frozen=True)
class AdapterIdentity:
    name: str
    version: str


@dataclass(frozen=True)
class Attempt:
    attempt_id: str
    host: str
    adapter: AdapterIdentity
    timeout_s: float = 600.0
    output_max_bytes: int = 65_536
    cost_max_usd: float = 0.0


class AdapterError(Exception):
    code = "adapter_error"


class AdapterRejected(AdapterError):
    code = "adapter_rejected"


class AdapterUnknown(AdapterError):
    code = "adapter_unknown"


class AdapterTimeout(AdapterUnknown):
    code = "adapter_timeout"


class MalformedReceipt(AdapterUnknown):
    code = "malformed_receipt"


class ExecutorDisabled(PreExecutionValidationError):
    pass


class Saturated(PreExecutionValidationError):
    pass


CancelResult = Literal["stopped_no_effect", "not_confirmed"]


class ExecutorAdapter(Protocol):
    identity: AdapterIdentity

    def check_ready(self) -> bool: ...
    def run_task(
        self, protocol_record: ProtocolRecord, task: ProtocolTask, attempt: Attempt
    ) -> Dict[str, Any]: ...
    def cancel(self, attempt_id: str) -> CancelResult: ...
    def readback(self, attempt_id: str) -> Optional[Dict[str, Any]]: ...


def normalize_receipt(receipt: Any, attempt: Attempt) -> Dict[str, Any]:
    """Validate a receipt's required keys and bound its output, cost and size."""
    if not isinstance(receipt, dict):
        raise MalformedReceipt("receipt is not an object")
    if receipt.get("run_id") != attempt.attempt_id:
        raise MalformedReceipt("receipt run_id does not match the attempt")
    if receipt.get("status") not in ("succeeded", "failed"):
        raise MalformedReceipt("receipt status is invalid")
    if not isinstance(receipt.get("output"), str):
        raise MalformedReceipt("receipt output is missing or not a string")
    if "cost_usd" not in receipt:
        raise MalformedReceipt("receipt cost_usd is missing")
    cost = receipt["cost_usd"]
    if cost is not None:
        if (
            isinstance(cost, bool)
            or not isinstance(cost, (int, float))
            or not math.isfinite(cost)
            or cost < 0
        ):
            raise MalformedReceipt("receipt cost_usd is invalid")

    normalized = dict(receipt)
    raw_output = normalized["output"].encode("utf-8")
    if len(raw_output) > attempt.output_max_bytes:
        normalized["output"] = raw_output[: attempt.output_max_bytes].decode(
            "utf-8", errors="ignore"
        )
        normalized["output_truncated"] = True
    if cost is not None and cost > attempt.cost_max_usd:
        normalized["cost_cap_exceeded"] = True
    if len(json.dumps(normalized, sort_keys=True).encode("utf-8")) > 262144:
        kept = {
            "run_id",
            "status",
            "output",
            "cost_usd",
            "output_truncated",
            "cost_cap_exceeded",
            "receipt_truncated",
        }
        normalized = {key: value for key, value in normalized.items() if key in kept}
        normalized["receipt_truncated"] = True
    return normalized


class MockExecutor:
    identity = AdapterIdentity("mock", "1")

    def __init__(self):
        self.executed_runs: List[Dict[str, Any]] = []
        self._latched_attempts = set()
        self._started_attempts = set()
        self._state_lock = threading.Lock()

    def check_ready(self) -> bool:
        return True

    def run_task(
        self, protocol_record: ProtocolRecord, task: ProtocolTask, attempt: Attempt
    ) -> Dict[str, Any]:
        with self._state_lock:
            if attempt.attempt_id in self._latched_attempts:
                raise AdapterRejected("attempt was cancelled before it started")
            self._started_attempts.add(attempt.attempt_id)
            receipt = {
                "run_id": attempt.attempt_id,
                "protocol_id": protocol_record.protocol_id,
                "protocol_digest": protocol_record.protocol_digest,
                "project_id": protocol_record.project_id,
                "task_key": task.task_key,
                "accountable_role": task.accountable_role,
                "status": "succeeded",
                "exit_code": 0,
                "executed_at": time.time(),
                "output": f"Executed mock run for step {task.task_key}",
                "cost_usd": 0.0,
            }
            self.executed_runs.append(receipt)
        return receipt

    def cancel(self, attempt_id: str) -> CancelResult:
        with self._state_lock:
            if attempt_id in self._started_attempts:
                return "not_confirmed"
            self._latched_attempts.add(attempt_id)
            return "stopped_no_effect"

    def readback(self, attempt_id: str) -> Optional[Dict[str, Any]]:
        return None
