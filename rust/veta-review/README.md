# veta-review

Runs read-only review agents on one git change and trusts none of their claims.

    veta-review run --repo PATH --base SHA --head SHA --out DIR \
      --agents design,security,performance,correctness,accessibility,truth [--config FILE]

`base` and `head` are full commit hashes. The change is the difference between exactly these two, so give
the merge base when the branch is behind. `DIR` is new or empty and outside the repo. Needs git 2.41 or newer.

1. Collects the evidence: the diff, the changed files, and the output of the configured commands. They run in
   a throwaway copy of head. One that did not run is "not run", never "passed".
2. Asks each agent, at most three at once. Each gets its own copy of the files and the evidence, and starts
   above the files, so that rules or hooks inside the change are not loaded by the agent's tool.
3. Looks up every finding in the commit. The file must exist and the quote must be within 3 lines of the given
   line, which is then corrected. Everything else is dropped and counted against the agent.
4. Writes `result.md`, `evidence/`, `agents/` (what each agent printed) and, last, `result.json`.

| Result | Exit | Meaning |
| --- | --- | --- |
| `pass` | 0 | every asked agent answered in the right form for this commit, and no block is open |
| `fail` | 3 | at least one checked block is open |
| `not_reviewed` | 4 | no open block, but an agent failed, timed out or answered badly. This is not a pass |

Exit 1 is a system error and 2 wrong use or a bad config; then there is no `result.json`. What an agent says
as its verdict is recorded, but only checked findings decide. A failed command does not decide either: it is
shown in the result and given to the agents. All text in the results that comes from agents or the repo is data.

Without `--config` the built-in [config.default.toml](config.default.toml) is used; copy it to change it. The
tasks of the agents are in [prompts/](prompts/).

Limits: the commands run code of the change with your rights, and the read-only mode of an agent is a promise of
its tool. The copies and the short list of environment names keep accidents away from the repo, not an attacker.
For changes of strangers, run all of it in a container.
