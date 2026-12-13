import { useMemo, useState } from "react";

type View = "plan" | "research" | "dispatch";
type Role = "Researcher" | "Architect" | "Engineer" | "Verifier";
type TaskStatus = "Complete" | "Ready" | "Waiting";

type Task = {
  id: string;
  role: Role;
  title: string;
  status: TaskStatus;
  note: string;
  agent: string;
};

const initialTasks: Task[] = [
  {
    id: "P-01",
    role: "Researcher",
    title: "Compare bundle contents",
    status: "Complete",
    note: "Finding R-01 links the project brief to the manifest criterion.",
    agent: "Perplexity",
  },
  {
    id: "P-02",
    role: "Architect",
    title: "Define export contract",
    status: "Ready",
    note: "Specify the bundle manifest and what must never be exported.",
    agent: "Claude",
  },
  {
    id: "P-03",
    role: "Engineer",
    title: "Build export action",
    status: "Waiting",
    note: "Implement the approved export contract and manifest builder.",
    agent: "Codex",
  },
  {
    id: "P-04",
    role: "Verifier",
    title: "Check bundle contents",
    status: "Waiting",
    note: "Verify the generated bundle against every acceptance criterion.",
    agent: "Antigravity",
  },
];

const roleCopy: Record<Role, string> = {
  Architect: "Sets scope, dependencies and acceptance criteria.",
  Researcher: "Records findings and links evidence to affected tasks.",
  Engineer: "Breaks work down and implements approved tasks.",
  Verifier: "Defines checks and records evidence against criteria.",
};

const navItems = [
  ["Map", "/assets/nav-map.svg"],
  ["Pipelines", "/assets/nav-pipelines.svg"],
  ["Fleet", "/assets/nav-fleet.svg"],
  ["Overview", "/assets/nav-overview.svg"],
  ["System", "/assets/nav-system.svg"],
];

function Button({
  children,
  primary = false,
  onClick,
  disabled = false,
  className = "",
}: {
  children: React.ReactNode;
  primary?: boolean;
  onClick?: () => void;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <button
      className={`ui-button ${primary ? "primary" : ""} ${className}`}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

function Label({ children, warn = false }: { children: React.ReactNode; warn?: boolean }) {
  return <p className={`eyebrow ${warn ? "warn" : ""}`}>{children}</p>;
}

function Card({
  children,
  selected = false,
  onClick,
  className = "",
}: {
  children: React.ReactNode;
  selected?: boolean;
  onClick?: () => void;
  className?: string;
}) {
  return (
    <button
      className={`item-card ${selected ? "selected" : ""} ${className}`}
      onClick={onClick}
      type="button"
    >
      {children}
    </button>
  );
}

function Rail() {
  return (
    <>
      <button className="life-button" type="button">
        ‹ <span>Life</span> <kbd>Esc</kbd>
      </button>
      <nav className="sector-rail" aria-label="Engine sectors">
        {navItems.map(([label, icon]) => (
          <button className={label === "Pipelines" ? "active" : ""} key={label} type="button">
            <img alt="" src={icon} />
            <span>{label}</span>
          </button>
        ))}
      </nav>
    </>
  );
}

function Header({
  view,
  setView,
  revision,
}: {
  view: View;
  setView: (view: View) => void;
  revision: number;
}) {
  return (
    <header className="project-header">
      <div>
        <p className="breadcrumb">ENGINE / PROJECTS &nbsp; / &nbsp; VEDA-CONTROL-PLANE</p>
        <h1>Dependency graph</h1>
        <p className="subtitle">Groom a shared execution plan with VEDA before work reaches the fleet.</p>
        <div className="view-tabs" role="tablist">
          <Button className={view === "plan" ? "tab-active" : ""} onClick={() => setView("plan")}>
            Plan
          </Button>
          <Button className={view === "research" ? "tab-active" : ""} onClick={() => setView("research")}>
            Research
          </Button>
          {view === "dispatch" && (
            <Button className="tab-active" onClick={() => setView("dispatch")}>
              Review dispatch
            </Button>
          )}
        </div>
      </div>
      <div className="header-actions">
        <span className="revision">PLAN REVISION {String(revision).padStart(2, "0")}</span>
        {view === "plan" && (
          <Button primary onClick={() => setView("dispatch")}>
            Review dispatch · 1 ready →
          </Button>
        )}
        {view !== "plan" && (
          <Button onClick={() => setView("plan")}>{view === "research" ? "Open plan →" : "Back to plan"}</Button>
        )}
      </div>
    </header>
  );
}

function TaskList({
  tasks,
  selectedId,
  setSelectedId,
  onAdd,
}: {
  tasks: Task[];
  selectedId: string;
  setSelectedId: (id: string) => void;
  onAdd: () => void;
}) {
  return (
    <section className="panel left-panel">
      <div className="panel-head">
        <h2>Task list</h2>
        <p>{tasks.length} tasks · 1 ready</p>
      </div>
      <div className="stack">
        {tasks.map((task) => (
          <Card key={task.id} selected={task.id === selectedId} onClick={() => setSelectedId(task.id)}>
            <Label>
              {task.id} · {task.role.toUpperCase()}
            </Label>
            <strong>{task.title}</strong>
            <small>{task.status === "Waiting" ? `Waits for P-0${Math.max(1, Number(task.id.slice(-1)) - 1)}` : task.status}</small>
          </Card>
        ))}
      </div>
      <Button className="full" onClick={onAdd}>
        + Add task
      </Button>
      <div className="panel-note">
        <Label>ASSIGN BY ROLE</Label>
        <p>Choose a harness at dispatch. Roles are not fixed to a harness.</p>
      </div>
    </section>
  );
}

function PlanView({
  tasks,
  selected,
  setSelectedId,
  onAdd,
  onEdit,
}: {
  tasks: Task[];
  selected: Task;
  setSelectedId: (id: string) => void;
  onAdd: () => void;
  onEdit: () => void;
}) {
  return (
    <main className="workspace-grid">
      <TaskList tasks={tasks} selectedId={selected.id} setSelectedId={setSelectedId} onAdd={onAdd} />
      <section className="panel main-panel">
        <div className="panel-head">
          <h2>Dependency graph</h2>
          <p>An arrow points from a prerequisite to the task it unlocks.</p>
        </div>
        <div className="dependency-field">
          <div className="dependency-title">
            <span>PLAN ORDER</span>
            <span>LEFT TO RIGHT</span>
          </div>
          <div className="task-flow">
            {tasks.map((task, index) => (
              <div className="flow-unit" key={task.id}>
                <Card selected={task.id === selected.id} onClick={() => setSelectedId(task.id)}>
                  <Label>{task.id} &nbsp;/&nbsp; {task.role}</Label>
                  <strong>{task.title}</strong>
                  <small className={`status ${task.status.toLowerCase()}`}>{task.status}</small>
                </Card>
                {index < tasks.length - 1 && <img alt="" className="flow-arrow" src="/assets/dependency-arrow.svg" />}
              </div>
            ))}
          </div>
          <p className="flow-note">Upstream changes can reopen downstream tasks.</p>
        </div>
        <h2 className="section-title">Role workspaces</h2>
        <div className="role-grid">
          {(Object.keys(roleCopy) as Role[]).map((role) => {
            const task = tasks.find((item) => item.role === role) ?? tasks[0];
            return (
              <Card key={role} selected={selected.role === role} onClick={() => setSelectedId(task.id)}>
                <div className="role-meta">
                  <Label>PROJECT ROLE</Label>
                  <span className="presence"><i /> {task.agent}</span>
                </div>
                <strong>{role}</strong>
                <small>{roleCopy[role]}</small>
              </Card>
            );
          })}
        </div>
      </section>
      <aside className="panel inspector">
        <div className="panel-head">
          <h2>Task inspector</h2>
          <p>{selected.id} · {selected.role}</p>
        </div>
        <h3>{selected.title}</h3>
        <Label>{selected.status === "Ready" ? "READY FOR DISPATCH REVIEW" : selected.status.toUpperCase()}</Label>
        <div className="detail-block">
          <Label>SCOPE</Label>
          <p>{selected.note}</p>
        </div>
        <div className="detail-block">
          <Label>ACCEPTANCE CRITERIA</Label>
          <p>• List each included file and its purpose.<br />• Specify how sensitive values are excluded.</p>
        </div>
        <div className="detail-block">
          <Label>ACTIVE HARNESS</Label>
          <div className="agent-row">
            {selected.agent === "Antigravity" ? <img alt="" src="/assets/antigravity.png" /> : <span>{selected.agent.slice(0, 1)}</span>}
            <div><strong>{selected.agent}</strong><small>Working in {selected.role} workspace</small></div>
          </div>
        </div>
        <div className="latest-edit">
          <Label>LATEST EDIT · {selected.role.toUpperCase()}</Label>
          <p>Updated this task in revision 03.</p>
        </div>
        <Button className="full bottom-button" onClick={onEdit}>Edit task</Button>
      </aside>
    </main>
  );
}

function ResearchView({ setView }: { setView: (view: View) => void }) {
  const [question, setQuestion] = useState("R-01");
  return (
    <main className="workspace-grid">
      <section className="panel left-panel">
        <div className="panel-head"><h2>Research questions</h2><p>2 questions · 1 open</p></div>
        <div className="stack">
          <Card selected={question === "R-01"} onClick={() => setQuestion("R-01")}>
            <Label>R-01 · FINDING READY</Label><strong>What belongs in the bundle?</strong><small>Linked to P-02</small>
          </Card>
          <Card selected={question === "R-02"} onClick={() => setQuestion("R-02")}>
            <Label>R-02 · OPEN</Label><strong>What should be excluded?</strong><small>Linked to P-02</small>
          </Card>
        </div>
        <Button className="full">+ Add question</Button>
        <div className="panel-note"><Label>RESEARCHER</Label><p>Investigates questions, records sources, and updates plan tasks with findings.</p></div>
      </section>
      <section className="panel main-panel">
        <div className="panel-head"><h2>Research notes</h2><p>{question} · {question === "R-01" ? "What belongs in the bundle?" : "What should be excluded?"}</p></div>
        <article className="finding-card">
          <Label>FINDING · {question}</Label>
          <h3>{question === "R-01" ? "Make the bundle contents reviewable" : "Exclude secrets by default"}</h3>
          <p>{question === "R-01" ? "Proposed: include a manifest that names each file and its purpose. A user should be able to review the list before creating the bundle." : "Environment files, credentials, access tokens, and generated secrets should never enter the export."}</p>
        </article>
        <h2 className="section-title">Evidence</h2>
        <article className="finding-card compact"><Label>S-01 · PROJECT NOTE</Label><h3>GitHub repository brief</h3><p>“Make the dependency graph reviewable before any agent begins work.”</p></article>
        <article className="finding-card compact"><Label>LIMITATION</Label><h3>What this doesn’t settle</h3><p>The brief doesn’t identify which generated files may contain sensitive values. Track those exclusions separately.</p></article>
        <div className="button-row"><Button>+ Add source</Button><Button>Edit finding</Button></div>
      </section>
      <aside className="panel inspector">
        <div className="panel-head"><h2>Plan impact</h2><p>Finding → acceptance criteria</p></div>
        <div className="detail-block"><Label>LINKED TASK</Label><p>P-02 · Define export contract</p></div>
        <div className="detail-block"><Label>CRITERION ADDED</Label><p>List each included file and its purpose.</p></div>
        <div className="detail-block"><Label>SOURCE</Label><p>S-01 · GitHub repository brief</p></div>
        <div className="latest-edit"><Label>EDIT HISTORY</Label><p>Researcher linked the finding.<br />Architect accepted the criterion in revision 03.</p></div>
        <Button className="full" onClick={() => setView("plan")}>Open linked task →</Button>
        <div className="panel-note"><Label>DISPATCH</Label><p>Research and plan edits do not send work to the fleet.</p></div>
      </aside>
    </main>
  );
}

function DispatchView({
  dispatched,
  approve,
  setView,
}: {
  dispatched: boolean;
  approve: () => void;
  setView: (view: View) => void;
}) {
  return (
    <main className="workspace-grid">
      <section className="panel left-panel">
        <div className="panel-head"><h2>Dispatch scope</h2><p>Only the selected task will run</p></div>
        <Card selected><Label>INCLUDED · P-02</Label><strong>Define export contract</strong><small>Architect · 1 task</small></Card>
        <Card><Label>NOT INCLUDED · P-03</Label><strong>Build export action</strong><small>Waits for P-02</small></Card>
        <Card><Label>NOT INCLUDED · P-04</Label><strong>Check bundle contents</strong><small>Waits for P-03</small></Card>
        <div className="panel-note"><Label>REVIEW RULE</Label><p>If the plan changes, review the new revision before dispatching.</p></div>
      </section>
      <section className="panel main-panel">
        <div className="panel-head"><h2>Review dispatch</h2><p>Review the exact work that will be sent to the fleet.</p></div>
        <article className="finding-card"><Label>P-02 · ARCHITECT · REVISION 03</Label><h3>Define export contract</h3><p>Specify the bundle manifest and what must never be exported.</p></article>
        <h2 className="section-title">Acceptance criteria</h2>
        <ol className="criteria"><li>List each included file and its purpose.</li><li>Specify how sensitive values are excluded.</li></ol>
        <hr />
        <h2 className="section-title">Prerequisites and evidence</h2>
        <article className="finding-card compact"><Label>P-01 · COMPLETE</Label><h3>Compare bundle contents</h3><p>Finding R-01 links the project brief to the manifest criterion.</p></article>
        <Button onClick={() => setView("research")}>View research evidence →</Button>
      </section>
      <aside className="panel inspector">
        <div className="panel-head"><h2>Approval</h2><p>Human approval required</p></div>
        <div className="detail-block"><Label>ASSIGNED ROLE</Label><p>Architect</p></div>
        <div className="detail-block"><Label>SELECTED HARNESS</Label><div className="agent-row"><span>C</span><div><strong>Claude</strong><small>Example assignment</small></div></div></div>
        <div className="detail-block"><Label>PLAN REVISION</Label><p>03 · This approval applies to P-02 only.</p></div>
        <div className="detail-block"><Label>WHAT HAPPENS NEXT</Label><p>Approval sends one task to the selected harness. Downstream tasks remain undispatched.</p></div>
        <div className="approval-actions">
          <Label warn={!dispatched}>{dispatched ? "DISPATCHED TO CLAUDE" : "NOT YET DISPATCHED"}</Label>
          <Button primary className="full" disabled={dispatched} onClick={approve}>
            {dispatched ? "Approved · Run queued" : "Approve and dispatch →"}
          </Button>
          <Button className="full" onClick={() => setView("plan")}>Back to plan</Button>
        </div>
      </aside>
    </main>
  );
}

export default function App() {
  const [view, setView] = useState<View>("plan");
  const [tasks, setTasks] = useState(initialTasks);
  const [selectedId, setSelectedId] = useState("P-02");
  const [revision, setRevision] = useState(3);
  const [dispatched, setDispatched] = useState(false);
  const selected = useMemo(() => tasks.find((task) => task.id === selectedId) ?? tasks[0], [tasks, selectedId]);

  const editSelected = () => {
    const next = window.prompt("Edit task title", selected.title);
    if (!next?.trim()) return;
    setTasks((current) => current.map((task) => task.id === selected.id ? { ...task, title: next.trim() } : task));
    setRevision((value) => value + 1);
    setDispatched(false);
  };

  const addTask = () => {
    const title = window.prompt("New task title");
    if (!title?.trim()) return;
    const id = `P-${String(tasks.length + 1).padStart(2, "0")}`;
    setTasks((current) => [...current, { id, role: "Engineer", title: title.trim(), status: "Waiting", note: "Newly added plan task.", agent: "Codex" }]);
    setSelectedId(id);
    setRevision((value) => value + 1);
  };

  return (
    <div className="app-shell">
      <div className="space-backdrop" aria-hidden="true" />
      <Rail />
      <Header view={view} setView={setView} revision={revision} />
      {view === "plan" && <PlanView tasks={tasks} selected={selected} setSelectedId={setSelectedId} onAdd={addTask} onEdit={editSelected} />}
      {view === "research" && <ResearchView setView={setView} />}
      {view === "dispatch" && <DispatchView dispatched={dispatched} approve={() => setDispatched(true)} setView={setView} />}
      <footer>
        <span>PROJECT &nbsp;/&nbsp; VEDA CONTROL PLANE</span>
        <span>Roles can edit the plan &nbsp;·&nbsp; Only you can approve dispatch</span>
        <span>{dispatched ? "1 RUN QUEUED" : "NO RUNS SENT"}</span>
      </footer>
    </div>
  );
}
