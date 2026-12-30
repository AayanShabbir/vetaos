#!/usr/bin/env python3
"""Fake docker program for the Rust veta-runner tests. State lives in $FAKE_DOCKER_STATE."""
import base64
import json
import os
import sys
from pathlib import Path

STATE = Path(os.environ["FAKE_DOCKER_STATE"])
STATE.mkdir(parents=True, exist_ok=True)
ARGS = sys.argv[1:]
with open(STATE / "calls.jsonl", "a", encoding="utf-8") as handle:
    handle.write(json.dumps(ARGS) + "\n")

config_path = STATE / "config.json"
config = json.loads(config_path.read_text()) if config_path.exists() else {}


def bump(kind):
    path = STATE / "counters.json"
    counters = json.loads(path.read_text()) if path.exists() else {}
    counters[kind] = counters.get(kind, 0) + 1
    path.write_text(json.dumps(counters))
    return counters[kind]


def exits():
    path = STATE / "exits.json"
    return json.loads(path.read_text()) if path.exists() else {}


def write_exits(value):
    (STATE / "exits.json").write_text(json.dumps(value))


def mount(argv, target):
    for i, token in enumerate(argv):
        if token == "-v" and i + 1 < len(argv):
            spec = argv[i + 1]
            if spec.endswith(":" + target):
                return spec[: -len(":" + target)]
    return None


def main():
    if not ARGS:
        return 0
    command = ARGS[0]
    if command == "ps":
        path = STATE / "ps_output"
        if path.exists():
            print(path.read_text(), end="")
        return 0
    if command == "network":
        sub = ARGS[1] if len(ARGS) > 1 else ""
        if sub == "ls":
            path = STATE / "network_ls_output"
            if path.exists():
                print(path.read_text(), end="")
            return 0
        if sub == "inspect":
            default = [{"Internal": True, "Options": {"com.docker.network.bridge.inhibit_ipv4": "true"}, "IPAM": {"Config": [{"Gateway": "172.30.0.1"}]}}]
            print(json.dumps(config.get("network_inspect", default)))
            return 0
        return 0
    if command == "run" and "/usr/bin/chmod" in ARGS:
        home = mount(ARGS, "/run-home")
        for token in ARGS[ARGS.index("a+rX") + 1:]:
            os.chmod(home + token[len("/run-home"):], 0o755)
        return 0
    if command == "run":
        role = "unknown"
        for token in ARGS:
            if token.startswith("vetaos.role="):
                role = token.split("=", 1)[1]
        number = bump(f"role-{role}")
        cid = f"{role}-{number}"
        code = int(config.get("harness_exit", 0))
        if role == "check":
            index = bump("check") - 1
            codes = config.get("check_exits", [0, 0, 0])
            code = int(codes[min(index, len(codes) - 1)])
            results = mount(ARGS, "/results")
            junits = config.get("junit", [])
            if results and index < len(junits) and junits[index] is not None:
                Path(results).mkdir(parents=True, exist_ok=True)
                (Path(results) / "junit.xml").write_text(junits[index])
            if results and index in config.get("second_result_in", []):
                (Path(results) / "b.xml").write_text(junits[index])
        if role == "harness":
            work = mount(ARGS, "/work")
            home = mount(ARGS, "/home/agent")
            veta = mount(ARGS, "/run/veta:ro")
            if work:
                for rel, text in (config.get("harness_files") or {}).items():
                    target = Path(work) / rel
                    target.parent.mkdir(parents=True, exist_ok=True)
                    target.write_text(text)
                for rel, encoded in (config.get("harness_bytes") or {}).items():
                    target = Path(work) / rel
                    target.parent.mkdir(parents=True, exist_ok=True)
                    target.write_bytes(base64.b64decode(encoded))
            if home:
                for rel, text in (config.get("home_files") or {}).items():
                    target = Path(home) / rel
                    target.parent.mkdir(parents=True, exist_ok=True)
                    target.write_text(text)
                    if config.get("home_private"):
                        # to a runner that is not root: the same as another user's 0600 file
                        os.chmod(target, 0)
                        os.chmod(target.parent, 0)
                for rel, target in (config.get("home_links") or {}).items():
                    (Path(home) / rel).unlink()
                    (Path(home) / rel).symlink_to(target)
            for name, text in (config.get("out_files") or {}).items():
                (Path(mount(ARGS, "/out")) / name).write_text(text)
            captured = {}
            if veta:
                for name in ("task", "pass", "webgate_url", "webgate_pass", "patch"):
                    path = Path(veta) / name
                    if path.exists():
                        captured[name] = path.read_text()
            passes = config.get("passes_path") or os.environ.get("VETA_RUNNER_WEBGATE_PASSES")
            if passes and Path(passes).exists():
                captured["passes"] = Path(passes).read_text()
            (STATE / "captured.json").write_text(json.dumps(captured))
            if config.get("harness_delay_s"):
                import time
                time.sleep(float(config["harness_delay_s"]))
            code = int(config.get("harness_exit", 0))
        current = exits()
        current[cid] = code
        write_exits(current)
        if config.get("stop_on_role") == role and config.get("stop_path"):
            Path(config["stop_path"]).write_text("")
        print(cid)
        return 0
    if command == "exec":
        if len(ARGS) > 5:
            print(config.get("hostproof_word", "timeout"))
        return 0
    if command == "wait":
        cid = ARGS[1] if len(ARGS) > 1 else ""
        print(exits().get(cid, config.get("wait_exit", 0)))
        return 0
    if command == "logs":
        lines = config.get("log_lines", [])
        for line in lines:
            print(line)
            sys.stdout.flush()
        return 0
    if command == "inspect":
        template = ARGS[2] if len(ARGS) > 2 and ARGS[1] == "--format" else ""
        if "State.Running" in template:
            print("false")
        elif "State.ExitCode" in template:
            print(0)
        else:
            print("0")
        return 0
    if command == "kill":
        if config.get("stop_on_kill"):
            (STATE / "killed").write_text("yes")
        return 0
    return 0


if __name__ == "__main__":
    sys.exit(main())
