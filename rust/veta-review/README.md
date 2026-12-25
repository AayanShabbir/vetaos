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
| `pass` | 0 | every asked agent reviewed this commit, no block is open, every required command passed |
| `fail` | 3 | at least one checked block is open, or a required command failed |
| `not_reviewed` | 4 | nothing failed, but an agent or a required command gave no usable result. This is not a pass |

Exit 1 is a system error and 2 wrong use or a bad config; then there is no `result.json`, and a refused request
creates nothing. All text in the results that comes from agents or the repo is data.

An agent did not review when it failed, timed out or answered in the wrong form or for another commit. It also
did not when a block it reported has no real place, when it says fail without a block, or when it names no
changed file that it checked. Its verdict alone never makes a pass.

Every configured command is required unless it says `required = false`. A usual command without any
configuration is shown as "not run" and does not decide.

`repo_changed` lists files of the repo that changed while this ran. It does not decide, because you may
have been working there yourself.

Without `--config` the built-in [config.default.toml](config.default.toml) is used; copy it to change it. The
tasks of the agents are in [prompts/](prompts/).

## Limits

The commands run code of the change with your rights, and the read-only mode of an agent is a promise of its
tool. The copies and the short list of environment names keep accidents away from the repo, not an attacker.
A process that leaves its group is found and killed as long as it still has its parent when this looks, once
a second.

On Linux, bubblewrap closes both gaps. Put this in front of any `argv`; `{work}` becomes the throwaway folder:

    "bwrap", "--ro-bind", "/", "/", "--dev", "/dev", "--proc", "/proc", "--bind", "{work}", "{work}",
    "--unshare-pid", "--die-with-parent",

The program can then write nowhere else, so give it what it needs with one more `--bind` each, such as the
folder where an agent keeps its sign-in or npm its cache. It can still read your files and use the network.
