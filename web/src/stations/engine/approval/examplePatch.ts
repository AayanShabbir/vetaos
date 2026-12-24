// Example data: a few made-up lines for each file of sample pull request #41.
const patch = (path: string, body: string) => `diff --git a/${path} b/${path}
--- a/${path}
+++ b/${path}
${body}`;

export const EXAMPLE_PATCHES: Readonly<Record<string, string>> = {
  'engine/sort.py': patch(
    'engine/sort.py',
    `@@ -1,18 +1,46 @@
 """Orders the tasks of a plan before they are dispatched."""

-from engine.models import Task
+from collections.abc import Iterable
+
+from engine.models import Task
+
+
+class CycleError(ValueError):
+    """Some tasks wait on each other, so no order exists."""
+
+    def __init__(self, task_ids: list[str]) -> None:
+        super().__init__("dependency cycle: " + ", ".join(task_ids))
+        self.task_ids = task_ids


-def order(tasks: list[Task]) -> list[Task]:
-    return sorted(tasks, key=lambda task: task.created_at)
+def order(tasks: Iterable[Task]) -> list[Task]:
+    """Every task comes after the tasks it depends on; ties keep their age order."""
+    by_id = {task.task_id: task for task in tasks}
+    waiting = {
+        task_id: {dep for dep in task.depends_on if dep in by_id}
+        for task_id, task in by_id.items()
+    }
+    ordered: list[Task] = []
+    while waiting:
+        ready = sorted(
+            (task_id for task_id, deps in waiting.items() if not deps),
+            key=lambda task_id: by_id[task_id].created_at,
+        )
+        if not ready:
+            raise CycleError(sorted(waiting))
+        for task_id in ready:
+            del waiting[task_id]
+            ordered.append(by_id[task_id])
+        for deps in waiting.values():
+            deps.difference_update(ready)
+    return ordered


 def blocked(task: Task, done: set[str]) -> bool:
-    return any(dep not in done for dep in task.depends_on)
+    """True while a dependency is not finished."""
+    return not done.issuperset(task.depends_on)


 def next_ready(tasks: list[Task], done: set[str]) -> Task | None:
     for task in order(tasks):
         if task.task_id not in done and not blocked(task, done):
             return task`,
  ),
  'engine/dispatch.py': patch(
    'engine/dispatch.py',
    `@@ -40,7 +40,12 @@ def dispatch(conn, request_id: str) -> str | None:
     tasks = load_tasks(conn, request_id)
     done = finished_ids(conn, request_id)
-    for task in tasks:
-        if not blocked(task, done):
-            return start(conn, task)
-    return None
+    try:
+        task = next_ready(tasks, done)
+    except CycleError as error:
+        needs_owner(conn, request_id, "dependency_cycle", error.task_ids)
+        return None
+    if task is None:
+        return None
+    return start(conn, task)

`,
  ),
  'engine/pg.py': patch(
    'engine/pg.py',
    `@@ -112,4 +112,6 @@ def load_tasks(conn, request_id: str) -> list[Task]:
     rows = conn.execute(
-        "SELECT * FROM engine.tasks WHERE request_id = %s",
+        "SELECT task_id, title, depends_on, created_at FROM engine.tasks "
+        "WHERE request_id = %s ORDER BY created_at, task_id",
         (request_id,),
     ).fetchall()
+    return [Task(**row) for row in rows]`,
  ),
  'engine/tests/test_sort.py': patch(
    'engine/tests/test_sort.py',
    `@@ -1,3 +1,15 @@
 import pytest

-from engine.sort import order
+from engine.sort import CycleError, order
+
+
+def test_a_dependency_runs_first(task):
+    later = task("b", depends_on=["a"], age=2)
+    first = task("a", age=1)
+    assert [t.task_id for t in order([later, first])] == ["a", "b"]
+
+
+def test_a_cycle_is_named(task):
+    with pytest.raises(CycleError) as error:
+        order([task("a", depends_on=["b"]), task("b", depends_on=["a"])])
+    assert error.value.task_ids == ["a", "b"]`,
  ),
  'engine/tests/test_dispatch.py': patch(
    'engine/tests/test_dispatch.py',
    `@@ -18,5 +18,4 @@ def test_dispatch_starts_a_ready_task(engine):
     request = engine.request(tasks=["a", "b"])
     started = engine.dispatch(request)
-    assert started is not None
-    assert started.startswith("run-")
+    assert started == engine.run_of("a")
`,
  ),
  'docs/engine.md': patch(
    'docs/engine.md',
    `@@ -8,3 +8,5 @@ ## Dispatch

 The Engine starts one task at a time.
+A task starts only when every task it depends on is finished.
+A cycle stops the request and asks the owner.
 `,
  ),
};
