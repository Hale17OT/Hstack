import React, { useEffect, useState, lazy, Suspense } from "react";
import { createRoot } from "react-dom/client";
import {
  Layers,
  PencilRuler,
  Workflow,
  LayoutDashboard,
  History,
  ChartNoAxesColumn,
  Play,
  Pause,
  SkipBack,
  SkipForward,
  ChevronRight,
  ArrowLeft,
  RefreshCw,
  PanelRight,
  Radio,
  Download,
  Settings2,
} from "lucide-react";
import "@fontsource-variable/inter/index.css";
import "@xyflow/react/dist/style.css";
import "./style.css";
import { exportRun } from "./export";
import { samples } from "./samples";
import { milestones, at, title, replayPosition } from "./timeline";
import { Mark, modelName } from "./ui";
import {
  LaunchDialog,
  ManageDialog,
  launchReceipt,
  clearLaunchReceipt,
  manageable,
} from "./Execution.jsx";
const Graph = lazy(() => import("./Graph"));
const Designer = lazy(() => import("./Designer.jsx"));
const Insights = lazy(() => import("./Insights.jsx"));
const date = (t) =>
  t
    ? new Date(t).toLocaleString(undefined, {
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      })
    : "—";
const duration = (s) =>
  s.end
    ? Math.round((Date.parse(s.end) - Date.parse(s.start)) / 1000) + "s"
    : "—";
const tabs = {
  Canvas: Workflow,
  Designer: PencilRuler,
  Overview: LayoutDashboard,
  Usage: ChartNoAxesColumn,
  History,
};
function currentTab() {
  return (
    Object.keys(tabs).find(
      (name) => location.hash === "#" + name.toLowerCase(),
    ) ?? "Canvas"
  );
}
function Usage({ run, demo }) {
  const [rows, setRows] = useState(null),
    [busy, setBusy] = useState(false),
    [stamp, setStamp] = useState(null);
  async function refresh() {
    setBusy(true);
    try {
      const res = await fetch("/usage", { headers: { "X-Studio": "usage" } });
      if (!res.ok) throw Error();
      setRows(await res.json());
      setStamp(new Date());
    } catch {
      setRows([]);
    } finally {
      setBusy(false);
    }
  }
  const record = run?.steps.findLast((s) => s.capacity?.length);
  const data = rows ?? record?.capacity ?? [];
  return (
    <section>
      <h1>Account usage</h1>
      <p>
        Remaining Codex capacity ·{" "}
        {rows
          ? "Current check " + date(stamp)
          : record
            ? "Routing snapshot " + date(record.end)
            : "No routing snapshot"}
      </p>
      {!demo && (
        <button className="primary" disabled={busy} onClick={refresh}>
          <RefreshCw size={16} />
          {busy ? "Checking…" : "Check current usage"}
        </button>
      )}
      {!data.length && (
        <p>
          {rows
            ? "No readings available. Check Codex sign-in and T3 settings."
            : "No account data for this run."}
        </p>
      )}
      {data.map((a) => (
        <article key={a.instanceId}>
          <strong>
            {a.instanceId}
            {a.instanceId === run?.parent ? " · Parent" : ""}
          </strong>
          {["fiveHourRemaining", "weeklyRemaining"].map((k, i) => (
            <div className="meter" key={k}>
              <span>{i ? "Weekly" : "5 hours"}</span>
              {a[k] == null ? (
                "Unavailable"
              ) : (
                <>
                  <progress max="100" value={a[k]} />
                  <b>{a[k]}%</b>
                </>
              )}
            </div>
          ))}
        </article>
      ))}
    </section>
  );
}
const sources = {
  workflow: "Workflow",
  skill: "Skill",
  delegation: "Delegation",
};
function origin(run) {
  return [sources[run.source || "workflow"], run.confidence]
    .filter(Boolean)
    .join(" · ");
}
function threadName(run) {
  return run.threadId
    ? "Thread " +
        (run.threadId.length > 16 ? run.threadId.slice(-12) : run.threadId)
    : "No thread";
}
function RunStatus({ status, steps }) {
  const children = steps.filter((s) => s.parentId);
  const outcomes = ["failed", "interrupted"]
    .map((state) => [state, children.filter((s) => s.status === state).length])
    .filter(([, count]) => count)
    .map(([state, count]) => `${count} ${state}`);
  return (
    <div className="state run-status">
      <Mark state={status} />
      <div>
        <span>{status}</span>
        {!!outcomes.length && (
          <small className="child-outcomes">
            Children · {outcomes.join(" · ")}
          </small>
        )}
      </div>
    </div>
  );
}
function Directory({
  runs,
  open,
  tab,
  filters,
  change,
  hasMore,
  loading,
  loadOlder,
}) {
  const { query, filter, source, group } = filters;
  const field = (key) => (e) => change({ ...filters, [key]: e.target.value });
  const matches = runs.filter(
    (r) =>
      (filter === "All" || r.status === filter) &&
      (!source || (r.source || "workflow") === source) &&
      [
        r.title,
        title(r.workflow),
        r.id,
        r.project,
        r.threadId,
        r.confidence,
        ...r.steps.flatMap((s) => [
          s.assignment?.name,
          ...(s.assignment?.topics ?? []),
        ]),
      ]
        .join(" ")
        .toLowerCase()
        .includes(query.toLowerCase()),
  );
  const groups = new Map();
  for (const run of matches) {
    const key = group ? run[group] || "" : "";
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(run);
  }
  return (
    <section>
      <h1>{tab}</h1>
      {tab === "Overview" && (
        <div className="metrics">
          {Object.entries({
            "Active runs": runs.filter((r) =>
              [
                "running",
                "pending",
                "queued",
                "starting",
                "preparing",
                "waiting",
              ].includes(r.status),
            ).length,
            "Agent steps": runs
              .flatMap((r) => r.steps)
              .filter((s) => s.kind === "agent").length,
            "Failed runs": runs.filter((r) => r.status === "failed").length,
          }).map(([label, n]) => (
            <article key={label}>
              {label}
              <h2>{n}</h2>
            </article>
          ))}
        </div>
      )}
      <div className="filters">
        <input
          aria-label="Search runs"
          placeholder="Search runs, projects or threads"
          value={query}
          onChange={field("query")}
        />
        <select aria-label="Source" value={source} onChange={field("source")}>
          <option value="">All sources</option>
          {Object.entries(sources).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
        <select aria-label="Status" value={filter} onChange={field("filter")}>
          {Array.from(
            new Set(["All", ...runs.map((r) => r.status), filter]),
          ).map((v) => (
            <option key={v} value={v}>
              {v === "All" ? "All statuses" : v}
            </option>
          ))}
        </select>
        <select aria-label="Group by" value={group} onChange={field("group")}>
          <option value="">Newest first</option>
          <option value="project">By project</option>
          <option value="threadId">By thread</option>
        </select>
      </div>
      {Array.from(groups, ([key, items]) => (
        <React.Fragment key={key}>
          {group && (
            <h3 className="group">
              {group === "project"
                ? key || "No project"
                : key
                  ? [items[0].project, threadName(items[0])]
                      .filter(Boolean)
                      .join(" · ")
                  : "No thread"}{" "}
              <b>{items.length}</b>
            </h3>
          )}
          {items.map((r) => (
            <button className="row" key={r.id} onClick={() => open(r.id)}>
              <span className="run-details">
                <strong>{r.title || r.id}</strong>
                <small>
                  {r.turnCount && r.turnCount + " turns | "}
                  {origin(r)} · {r.steps.length} recorded{" "}
                  {r.steps.length === 1 ? "step" : "steps"} · {date(r.start)}
                  {r.threadId && (
                    <small>
                      {[r.project, threadName(r)].filter(Boolean).join(" · ")}
                    </small>
                  )}
                </small>
                {r.steps.some((s) => s.assignment) && (
                  <small>
                    Inferred ·{" "}
                    {[
                      ...new Set(
                        r.steps.map((s) => s.assignment?.name).filter(Boolean),
                      ),
                    ].join(" · ")}
                  </small>
                )}
              </span>
              <RunStatus status={r.status} steps={r.steps} />
              <ChevronRight size={16} />
            </button>
          ))}
        </React.Fragment>
      ))}
      {!matches.length && (
        <p>No matching runs. Try clearing a filter or changing your search.</p>
      )}
      {hasMore && (
        <button className="load-older" onClick={loadOlder} disabled={loading}>
          {loading ? "Loading older history…" : "Load older history"}
        </button>
      )}
    </section>
  );
}
function StepList({ steps, active, inspect }) {
  const children = new Map();
  const visible = new Set(steps.map((s) => s.id));
  for (const step of steps) {
    const key = visible.has(step.parentId) ? step.parentId : null;
    if (!children.has(key)) children.set(key, []);
    children.get(key).push(step);
  }
  return children.get(null)?.map((step) => {
    const agents = children.get(step.id) || [];
    const issues = agents.filter((s) =>
      ["failed", "interrupted"].includes(s.status),
    );
    return (
      <React.Fragment key={step.id}>
        {row(step)}
        {agents.length > 0 && (
          <details className="agent-list" open>
            <summary>
              {agents.length} delegated
              {issues.length > 0 && " · " + issues.length + " issues"}
            </summary>
            {agents.map(row)}
          </details>
        )}
      </React.Fragment>
    );
  });

  function row(s) {
    return (
      <button
        key={s.id}
        className="step"
        aria-pressed={active === s.id}
        onClick={() => inspect(s.id)}
      >
        <Mark state={s.status} />
        <span>
          <strong>{s.label}</strong>
          <small>
            {modelName(s)} · {s.status}
          </small>
        </span>
      </button>
    );
  }
}
function Workspace({ run, cursor, seek, events, count, steps, initialPane }) {
  const [playing, play] = useState(false),
    [speed, setSpeed] = useState(1),
    [view, setView] = useState("Execution"),
    [focused, focus] = useState(false),
    [selected, pick] = useState(null),
    [mobile, setMobile] = useState(initialPane);
  const current = events[count - 1];
  const active =
    steps.find((s) => s.id === selected) ||
    (run.turnCount && cursor === null && steps[0]) ||
    steps.find((s) => s.id === current?.step.id) ||
    steps.at(-1);
  const childUrl =
    active?.parentId && run.steps.find((s) => s.id === active.id)?.threadUrl;
  function move(n) {
    play(false);
    seek(n);
    pick(null);
  }
  useEffect(() => {
    if (!playing) return;
    if (count >= events.length) {
      play(false);
      return;
    }
    const timer = setTimeout(() => seek(count + 1), 1000 / speed);
    return () => clearTimeout(timer);
  }, [playing, count, events.length, speed]);
  function inspect(id) {
    play(false);
    pick(id);
    setMobile("Inspector");
  }
  function replayFrom(id) {
    const start = events.findIndex((e) => !e.done && e.step.id === id);
    if (start < 0) return;
    pick(null);
    seek(start + 1);
    setView("Execution");
    setMobile("Graph");
    play(true);
  }
  if (!steps.length)
    return (
      <section>
        <h2>Waiting for the first recorded step</h2>
      </section>
    );
  return (
    <>
      <div className="mobile">
        {["Steps", "Graph", "Inspector"].map((k) => (
          <button
            key={k}
            aria-pressed={mobile === k}
            onClick={() => setMobile(k)}
          >
            {k}
          </button>
        ))}
      </div>
      <div className={"workspace show" + mobile}>
        <aside className="steps">
          <h3>
            Execution steps <b>{steps.length}</b>
          </h3>
          {run.threadId && (
            <div className="context">
              <strong>{origin(run)}</strong>
              {run.turnCount && (
                <small>
                  {steps.filter((s) => s.turn && !s.parentId).length} linked
                  turns
                </small>
              )}
              <small>
                {[run.project, threadName(run)].filter(Boolean).join(" · ")}
              </small>
              <small>{run.evidence}</small>
              {run.threadUrl && (
                <a href={run.threadUrl}>
                  Open in T3 <ChevronRight size={14} />
                </a>
              )}
            </div>
          )}
          <StepList steps={steps} active={active.id} inspect={inspect} />
        </aside>
        <div className="graph">
          <div className="view-switch" role="group" aria-label="Run view">
            {["Execution", "Stages", "Timeline"].map((name) => (
              <button
                key={name}
                aria-pressed={view === name}
                onClick={() => setView(name)}
              >
                {name}
              </button>
            ))}
            {view !== "Timeline" && (
              <button
                className="focus-toggle"
                aria-pressed={focused}
                onClick={() => focus(!focused)}
                title="Highlight the selected step, its ancestors and descendants"
              >
                Focus
              </button>
            )}
          </div>
          <div className="hint">
            {view === "Timeline"
              ? "Select a step to inspect it · scrub below to change time"
              : view === "Stages"
                ? run.threadId
                  ? "Recorded turns · expand to inspect agents"
                  : "Inferred stages · expand to inspect steps"
                : run.steps.length === 1
                  ? "Only one step recorded for this run"
                  : run.turnCount
                    ? "Blue = continuation | Gray = delegation"
                    : run.threadId
                      ? steps.some((s) => s.assignment)
                        ? "Recorded links · inferred roles"
                        : "Recorded parent and child agents"
                      : "Inferred order · dashed = fix, retry, fallback or revision"}
          </div>
          <Suspense fallback={<p>Arranging steps…</p>}>
            {view === "Timeline" ? (
              <div className="timeline-scroll">
                <Insights
                  steps={steps}
                  active={active.id}
                  pick={inspect}
                  time={current?.time}
                  live={
                    cursor === null && steps.some((s) => s.status === "running")
                  }
                />
              </div>
            ) : (
              <Graph
                steps={steps}
                pick={inspect}
                active={active.id}
                motion={
                  playing ||
                  (cursor === null && steps.some((s) => s.status === "running"))
                }
                grouped={view === "Stages"}
                focusId={focused ? active.id : null}
              />
            )}
          </Suspense>
        </div>
        <aside className="inspector">
          <h3>
            <PanelRight size={16} />
            Agent inspector
          </h3>
          <h2>{active.label}</h2>
          <div className="step-actions">
            <button
              onClick={() => {
                focus(true);
                setView("Execution");
                setMobile("Graph");
              }}
            >
              Focus path
            </button>
            <button onClick={() => replayFrom(active.id)}>
              Replay from here
            </button>
          </div>
          <div className="state">
            <Mark state={active.status} />
            {active.status}
          </div>
          {active.turn && !active.parentId && (
            <div className="context">
              <strong>Main agent turn #{active.turn}</strong>
              {active.continuationId && (
                <small>
                  Continues{" "}
                  {run.steps.find((s) => s.id === active.continuationId)?.label}
                </small>
              )}
            </div>
          )}
          {active.parentId && run.threadId && (
            <div className="context">
              <strong>Assignment</strong>
              {active.assignment ? (
                <>
                  <span>
                    {[active.assignment.role, ...active.assignment.topics]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                  <small>Inferred from the delegation title</small>
                </>
              ) : (
                <small>Purpose unavailable from the recorded title</small>
              )}
            </div>
          )}
          {childUrl && (
            <a className="thread-link" href={childUrl}>
              Open in T3 <ChevronRight size={14} />
            </a>
          )}
          <dl>
            {Object.entries({
              Model: modelName(active),
              Effort: active.effort,
              Provider: active.account,
              "Plan only": Object.keys(active.attribution ?? {})
                .filter((k) => active.attribution[k] === "plan")
                .join(", "),
              "Thread defaults": Object.keys(active.attribution ?? {})
                .filter((k) => active.attribution[k] === "thread")
                .join(", "),
              Started: date(active.start),
              Duration: duration(active),
              Attempts: active.attempts,
            }).map(
              ([k, v]) =>
                v != null &&
                v !== "" && (
                  <div key={k}>
                    <dt>{k}</dt>
                    <dd>{v}</dd>
                  </div>
                ),
            )}
          </dl>
          <h3>Outcome</h3>
          <p>{active.summary || "No outcome recorded at this point."}</p>
          {!!active.capacity?.length && (
            <>
              <h3>Routing snapshot</h3>
              {active.capacity.map((a) => (
                <p key={a.instanceId}>
                  {a.instanceId}
                  <small>
                    5h {a.fiveHourRemaining ?? "—"}% · Weekly{" "}
                    {a.weeklyRemaining ?? "—"}%
                  </small>
                </p>
              ))}
            </>
          )}
        </aside>
      </div>
      <footer>
        <button
          aria-label="Previous event"
          disabled={count <= 1}
          onClick={() => move(count - 1)}
        >
          <SkipBack />
        </button>
        <button
          className="primary"
          aria-label={playing ? "Pause replay" : "Play replay"}
          title={playing ? "Pause replay" : "Play replay"}
          onClick={() => {
            pick(null);
            if (count === events.length) seek(1);
            play(!playing);
          }}
        >
          {playing ? <Pause /> : <Play />}
        </button>
        <button
          aria-label="Next event"
          disabled={count >= events.length}
          onClick={() => move(count + 1)}
        >
          <SkipForward />
        </button>
        <select
          aria-label="Replay speed"
          value={speed}
          onChange={(e) => setSpeed(+e.target.value)}
        >
          {[1, 2, 4].map((n) => (
            <option key={n} value={n}>
              {n}×
            </option>
          ))}
        </select>
        <span>
          {cursor === null ? "Latest" : "Replay"} · {count}/{events.length}
          <small>
            {current?.step.label} ·{" "}
            {current?.done ? current.step.status : "started"}
          </small>
        </span>
        <input
          type="range"
          aria-label="Replay position"
          min="1"
          max={events.length}
          value={count}
          onChange={(e) => move(+e.target.value)}
        />
        <button disabled={cursor === null} onClick={() => move(null)}>
          Latest
        </button>
      </footer>
    </>
  );
}
function App() {
  const demo = location.search === "?demo";
  const [data, update] = useState(demo ? samples : []),
    [status, setStatus] = useState(demo ? "Sample data" : "Connecting…");
  const [limit, setLimit] = useState(100);
  const [history, setHistory] = useState({ limit: 100, hasMore: false });
  const [filters, change] = useState({
    query: "",
    filter: "All",
    source: "",
    group: "",
  });
  const [initialPane, setInitialPane] = useState("Steps");
  const [id, setId] = useState(null),
    [tab, setTab] = useState(currentTab),
    [anchor, setAnchor] = useState(null);
  const [visited, setVisited] = useState(tab === "Designer");
  const [launch, setLaunch] = useState(null);
  const [pendingRun, setPendingRun] = useState(() =>
    demo ? null : (launchReceipt()?.runId ?? null),
  );
  const [manageId, setManageId] = useState(null);
  function showTab(name) {
    if (name === "Designer") setVisited(true);
    if (name !== "Canvas") setManageId(null);
    setTab(name);
  }
  useEffect(() => {
    const restore = () => showTab(currentTab());
    window.addEventListener("hashchange", restore);
    return () => window.removeEventListener("hashchange", restore);
  }, []);
  function go(name) {
    if (name === tab) return;
    const hash = name === "Canvas" ? "" : "#" + name.toLowerCase();
    window.history.pushState(
      null,
      "",
      location.pathname + location.search + hash,
    );
    showTab(name);
  }
  useEffect(() => {
    if (demo) return;
    const stream = new EventSource(
      limit === 100 ? "/events" : `/events?limit=${limit}`,
    );
    stream.onmessage = (e) => {
      const msg = JSON.parse(e.data);
      if (msg.runs) {
        update(msg.runs);
        setHistory({ limit, hasMore: msg.hasMore === true });
      }
      setStatus(msg.error || "Connected");
    };
    stream.onerror = () => setStatus("Disconnected · Reconnecting…");
    return () => stream.close();
  }, [demo, limit]);
  const run =
    data.find((r) => r.id === id) || (!pendingRun && !launch ? data[0] : null);
  const events = tab === "Canvas" && run ? milestones(run) : [];
  // A reconnect can insert earlier milestones. Keep a paused event anchored.
  const cursor = replayPosition(events, anchor, run?.id);
  function seek(n) {
    const event = n && events[n - 1];
    setAnchor(
      event
        ? { run: run.id, id: event.step.id, done: event.done, time: event.time }
        : null,
    );
  }
  const count = cursor ?? events.length;
  const isReplay = tab === "Canvas" && cursor !== null;
  const connected = status === "Connected";
  const manageActive = !demo && tab === "Canvas" && run?.source === "workflow";
  const controlsLive = manageActive && connected && !isReplay;
  const steps = isReplay ? at(events, count) : (run?.steps ?? []);
  const replayParent =
    run?.threadId && !run.turnCount && steps.find((s) => !s.parentId);
  const runStatus =
    isReplay && count < events.length
      ? replayParent?.status || "running"
      : run?.status;
  useEffect(() => {
    if (run && run.id !== id) {
      setId(run.id);
      seek(null);
    }
  }, [run, id]);
  function open(id) {
    setManageId(null);
    setId(id);
    setInitialPane(tab === "History" ? "Graph" : "Steps");
    seek(null);
    go("Canvas");
  }
  useEffect(() => {
    if (!pendingRun || !data.some((r) => r.id === pendingRun)) return;
    clearLaunchReceipt(pendingRun);
    setPendingRun(null);
    setId(pendingRun);
    setInitialPane("Graph");
    setAnchor(null);
    go("Canvas");
  }, [data, pendingRun, tab]);

  const launchDisabled = !!pendingRun;
  const launchUnavailable = "Waiting for the new run to appear.";
  return (
    <main>
      <header>
        <div className="brand">
          <Layers />
          Hstack <em>Studio</em>
        </div>
        <nav>
          {Object.entries(tabs).map(([name, Icon]) => (
            <button
              key={name}
              aria-pressed={tab === name}
              onClick={() => go(name)}
            >
              <Icon size={16} />
              {name}
            </button>
          ))}
        </nav>
        <a href={demo ? "/" : "?demo"}>
          {demo ? <ArrowLeft size={15} /> : <Radio size={15} />}
          {demo ? "Return to T3" : "Explore sample"}
        </a>
      </header>
      {visited && (
        <div className="designer-host" hidden={tab !== "Designer"}>
          <Suspense fallback={<p>Opening Designer…</p>}>
            <Designer
              visible={tab === "Designer"}
              onRun={demo ? undefined : (draft) => setLaunch({ draft })}
              runDisabled={launchDisabled}
              runUnavailable={launchUnavailable}
            />
          </Suspense>
        </div>
      )}
      {tab !== "Designer" && (
        <>
          <div className={demo ? "bar" : "bar execution-bar"}>
            <div className="source" aria-live="polite">
              {demo
                ? "Sample data"
                : status === "Connected"
                  ? "● T3 local"
                  : "T3 offline"}
            </div>
            {run && (
              <>
                <span>{title(run.workflow)}</span>
                <ChevronRight size={14} />
                <select
                  aria-label="Run"
                  value={run.id}
                  onChange={(e) => open(e.target.value)}
                >
                  {data.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.project && r.project + " · "}
                      {r.turnCount && r.turnCount + " turns | "}
                      {r.title || r.id} · {date(r.start)}
                    </option>
                  ))}
                </select>
              </>
            )}
            {(run || !demo) && (
              <div className="bar-actions">
                {!demo && (
                  <button
                    type="button"
                    className="execution-trigger"
                    disabled={launchDisabled}
                    title={launchDisabled ? launchUnavailable : undefined}
                    onClick={() => setLaunch({})}
                  >
                    <Play size={15} />
                    Run workflow
                  </button>
                )}
                {manageActive && manageable(run.status) && (
                  <button
                    type="button"
                    className="execution-trigger"
                    disabled={!controlsLive}
                    title={
                      controlsLive
                        ? undefined
                        : "Connect to T3 and return to Latest to manage this run."
                    }
                    onClick={() => setManageId(run.id)}
                  >
                    <Settings2 size={15} />
                    Manage
                  </button>
                )}
                {run && (
                  <>
                    <button
                      aria-label="Export full run as HTML"
                      title="Export full run as HTML"
                      onClick={() => exportRun(run)}
                    >
                      <Download size={15} />
                    </button>
                    <RunStatus status={runStatus} steps={steps} />
                  </>
                )}
              </div>
            )}
          </div>
          {!demo && status !== "Connected" && (
            <div role="alert">
              {status}
              {data.length ? " · Showing last known data" : ""}
            </div>
          )}
          {tab === "Usage" ? (
            <Usage key={run?.id} run={run} demo={demo} />
          ) : tab !== "Canvas" && (run || history.hasMore) ? (
            <Directory
              tab={tab}
              runs={data}
              open={open}
              filters={filters}
              change={change}
              hasMore={history.hasMore}
              loading={limit !== history.limit}
              loadOlder={() => setLimit(limit + 100)}
            />
          ) : !run && !pendingRun ? (
            <section className="empty">
              <Workflow size={40} />
              <h1>No Hstack runs yet</h1>
              <p>
                Run an Hstack workflow, use a delivery or design skill, or
                delegate work in T3. Recorded activity will appear here.
              </p>
              <a className="primary" href="?demo">
                Explore sample runs <ChevronRight size={16} />
              </a>
            </section>
          ) : run ? (
            <>
              <h1 className="sr-only">
                Execution canvas for {run.title || run.id}
              </h1>
              <Workspace
                key={run.id}
                initialPane={initialPane}
                run={run}
                cursor={cursor}
                seek={seek}
                steps={steps}
                events={events}
                count={count}
              />
            </>
          ) : null}
        </>
      )}
      {pendingRun && (
        <div className="execution-pending" role="status">
          Run accepted. Waiting for it to appear on the Canvas.
          <button
            onClick={() => {
              clearLaunchReceipt(pendingRun);
              setPendingRun(null);
            }}
          >
            Dismiss · Keep running
          </button>
        </div>
      )}
      {launch && (
        <LaunchDialog
          connected={connected}
          draft={launch.draft}
          onClose={() => setLaunch(null)}
          onStarted={(runId) => {
            setPendingRun(runId);
            setLaunch(null);
          }}
        />
      )}
      {manageId && manageActive && run.id === manageId && (
        <ManageDialog
          run={run}
          live={controlsLive}
          onClose={() => setManageId(null)}
        />
      )}
    </main>
  );
}
createRoot(document.getElementById("root")).render(<App />);
