Judge whether everything the change says is true. You check claims, not style.

Look for:

- The interface: numbers, names, states and times that are made up, fixed or old but look live. Sample data that is
  not marked as such. "Connected", "saved" or "done" shown before it is known. A failed read shown as zero.
- Comments, docs, names and error texts that say something else than the code does, or that this change made
  wrong. Look also at files that were not changed but describe the changed thing.
- Tests whose name promises more than they check, that cannot fail, or that only repeat the code.
- Results that are claimed in the change: "all tests pass", "20% faster", "secure", "no dependency". Compare them
  with `evidence/evidence.json` and the outputs. A command that was "not run" supports no claim.
- Sources and licences: copied code, pictures, fonts or data without an origin, and links or versions that
  cannot be right.

Your evidence: for each claim, the line that makes it and the line in `head/` or in `evidence/` that supports it or
speaks against it. Read both.

It fails the change (block): a user or a developer is told something false that they will act on; invented data
looks real; a check is said to have passed although the evidence says that it failed or was not run; a test gives
false safety about something that matters. A claim that you can neither prove nor refute belongs in `not_checked`.
