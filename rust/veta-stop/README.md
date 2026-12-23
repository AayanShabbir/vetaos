# veta-stop

Ends every VetaOS run container, also when the engine, the database and the models are down.

    VETA_RUNNER_STATE_DIR=/path/of/the/runner/state veta-stop

Use the same state folder and the same Docker access as the runner. It takes no arguments.

1. Leaves the file `STOP` in the state folder, so the runner starts nothing new.
2. Ends containers that have a `vetaos.run_id` label and the `vetaos.role` `harness`, `proxy` or `check`:
   stop with 5 seconds of grace, then kill. Nothing else is touched.
3. Repeats until two looks in a row, 2 seconds apart, find none. A container that Docker was still starting
   can appear after that: the runner sees `STOP` when its `docker run` returns, and removes it.

Prints JSON on stdout and one plain sentence on stderr. Exit 0: all stopped and the marker is in place.
Exit 1: something is not proven, and the sentence names what is still alive. Exit 2: wrong use, nothing done.

Runs start again when a person removes the file: `rm "$VETA_RUNNER_STATE_DIR/STOP"`.
Ended containers and their networks stay for the runner to save evidence and clean up.
