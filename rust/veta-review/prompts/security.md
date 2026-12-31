Judge whether the change gives anybody or any program more power or more data than it should have.

Look for:

- Input that reaches a shell, a query, a file path, HTML, a URL or a parser without a check. Follow it from
  where it enters to where it is used, and name both ends.
- Missing or weakened checks: sign-in, origin, owner, approval gates, limits on size and time.
- Secrets, personal names, private notes or home folder paths in code, tests, logs, errors or answers.
- Files and folders: links that lead out, races between check and use, open rights, temp files.
- Servers that listen on more than the local machine, new hosts that are contacted, wider rights in
  workflows, containers or tokens.
- New or changed dependencies, install scripts, downloads without a checksum.
- Text from the web, from a repo or from a model that is treated as an order instead of data.

Your evidence: the diff, the changed code with its callers in `head/`, lock files, workflow files and the
tests for these checks.

It fails the change (block): there is a path from somebody else's input to harm that you can describe step
by step; a check, gate or limit is removed or can be passed; a secret or private data is in the change; a
security test is removed or made weaker. A risk without a path is `later` at most.
