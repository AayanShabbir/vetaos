# veta-github

Reads GitHub for the dashboard and prints one JSON deck. It can only read: the only call in it is GET.

    veta-github deck --repo owner/name [--repo owner/name ...] [--public] [--agent name ...]

- Without `--public` it runs `gh api` with fixed arguments. The token stays inside `gh`.
- With `--public` it asks `api.github.com` without sign-in: public repositories, 60 calls an hour for each address.
- `--agent` names an agent that commits with a name or mail address this program does not know.

Exit 0: the deck was printed, also when parts of it are unknown. Exit 1: system error. Exit 2: wrong use.

## The deck

`pulls`, `issues`, `actions`, `commits` and `unreleased` each have a `source`, and one for each repository in `repos`:

    { "state": "live|stale|unknown", "as_of": "2026-12-25T12:00:00Z" or null, "reason": "..." }

`live`: GitHub confirmed it now or within the minute for which it asks not to be asked again. `stale`: a kept copy,
because GitHub could not be read or, without sign-in, to save calls. `unknown`: nothing to show. A part has the state of its worst repository, and the
repositories that could be read are still in it. `reason` is left out when there is nothing to say. `truncated` in
`repos` is true when GitHub has more than was read.

**Null means unknown, never zero or none.** An empty list means that GitHub was asked and there is nothing.

| part | what is in it |
|---|---|
| `pulls` | `open` (number), `items`: open ones with `checks`, `checks_state`, `review`, `conflicts`, `age_days`; then the 20 closed last without these |
| `issues` | `open`, `items` with `stale` (no news for `stale_after_days`, or labelled so) |
| `actions` | `matrix`: workflows down, the newest 20 commits across; `slowest_jobs`; `flaky_tests` |
| `commits` | `days`: 365 days (UTC) with `total`, `person`, `agent`, all repositories together; `by_repo`: the same for each |
| `unreleased` | for each repository the latest `release`, the `count` of commits after it and the newest 100 |
| `rate` | calls `left` of `limit`, `resets_at`, `blocked_until`, `calls_made` |

- A commit is an agent's when its author or a `Co-Authored-By` in its last paragraph is a machine (`[bot]`, a `noreply@`
  address, a known tool, or an `--agent`), or when GitHub says that its author is a bot. All others are a person's.
- `flaky_tests` are jobs that failed and later passed on the same commit. `failed_tests` names the tests: from what the
  test tool reported to GitHub, or else, with `gh`, from the log of the job (node, pytest, cargo, vitest, jest and go).
  Only the names are kept of a log.
- `actions` looks at the newest runs only: 200 with `gh`, 100 without sign-in. One deck reads the jobs of about 48 or 7 of
  them, and the next ones go on from there: see `runs_with_jobs` of `runs_finished`.
- With `gh`, a year with more than 100 commits is read month by month, up to 3000 commits each. Without sign-in the
  newest 1200 are read. The days before that are null.

## Calls

Answers are kept in `$XDG_CACHE_HOME/veta-github` or `~/.cache/veta-github` (folders 0700, files 0600) and asked for
again with their ETag. With `gh` an unchanged answer costs nothing. The jobs of a finished run are asked for once.
Files older than two weeks go, and the oldest when all are over 256 MB.

Without sign-in an unchanged answer costs a call too, so a kept one is used for 30 minutes before GitHub is asked again.

When GitHub asks to wait, or no calls are left, nothing is asked until that time, by later runs and by runs at the same
time too. With `gh` the last 100 calls of the hour stay free for you. A deck starts no call after 60 seconds.
