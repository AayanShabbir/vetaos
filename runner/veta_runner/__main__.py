"""python -m veta_runner entry point."""
import os
import sys

from veta_runner.config import ConfigError, load_config, log
from veta_runner.lifecycle import Runner


def main() -> int:
    try:
        config = load_config(os.environ)
    except ConfigError as exc:
        log(str(exc))
        return 2
    Runner(config).run()
    return 0


if __name__ == "__main__":
    sys.exit(main())
