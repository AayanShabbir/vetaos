Judge whether the change does what it is meant to do, in every case that can really happen.

Look for:

- Wrong results: conditions the wrong way round, off by one, wrong units or time zones, rounding, null, empty,
  zero and very large input.
- Errors that are swallowed, hidden or turned into a success, and work that is half done when something fails.
- Order and time: races, answers that arrive late or twice, retries that do something a second time, state that
  survives when it should not.
- Contracts: callers, types, schemas, stored data and other languages in the repo that still expect the old
  form. Search `head/` for every changed name.
- Tests: does a test fail without the change? Which new branch has none? Was a test removed, skipped or made
  weaker?

Your evidence: the diff, the callers and tests in `head/`, and the outputs of `typecheck`, `lint` and `tests`. When a
command failed, read its output and find out whether this change is the cause.

It fails the change (block): there is a realistic input or order of events with a wrong result, a crash or lost
data; a type check or test fails because of the change; a caller is left broken; a test was weakened to get a
pass. Quote the line in `head/` that is wrong, not only the test.
