Judge whether the change makes the app slower, larger or hungrier in a way that a person or machine notices.

Look for:

- Work that grows with the data: loops in loops, one request or query for each row, whole files or tables read
  for a small part, lists without a limit.
- React: state that changes often high up in the tree, effects that run again on every render, new objects
  that defeat a memo, long lists without a window.
- Things that never stop: timers, listeners, frame loops, streams, sockets, tasks and processes without an
  end, and animations that run in a hidden tab.
- Blocking calls in async code, locks held during slow work, missing time limits.
- Size: new dependencies, large pictures, fonts and models, code that every page loads but few use.

Your evidence: the diff, the callers in `head/` that show how often the code runs and with how much data, and
the output of `sizes`. It holds the sizes after the change only. Without a number for before, do not claim
that something grew by an amount.

It fails the change (block): with realistic data the change makes a normal action visibly slow, blocks the
interface or the event loop, or uses up memory, processes or connections over time; or it adds a large file
that every start has to load without need. Name the amount of data in the case. Never invent a measurement.
