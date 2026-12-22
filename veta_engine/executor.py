import uuid
import time
from dataclasses import dataclass
from typing import Dict, Any, List
from veta_engine.protocol import ProtocolRecord, ProtocolTask, PreExecutionValidationError


@dataclass(frozen=True)
class AdapterIdentity:
    name: str
    version: str


class ExecutorDisabled(PreExecutionValidationError):
    pass


class Saturated(PreExecutionValidationError):
    pass


class MockExecutor:
    identity = AdapterIdentity("mock", "1")

    def __init__(self):
        self.executed_runs: List[Dict[str, Any]] = []

    def check_ready(self) -> bool:
        return True

    def run_task(self, protocol_record: ProtocolRecord, task: ProtocolTask) -> Dict[str, Any]:
        receipt = {
            "run_id": f"run-{uuid.uuid4().hex[:8]}",
            "protocol_id": protocol_record.protocol_id,
            "protocol_digest": protocol_record.protocol_digest,
            "project_id": protocol_record.project_id,
            "task_key": task.task_key,
            "accountable_role": task.accountable_role,
            "status": "succeeded",
            "exit_code": 0,
            "executed_at": time.time(),
            "output": f"Executed mock run for step {task.task_key}"
        }
        self.executed_runs.append(receipt)
        return receipt
