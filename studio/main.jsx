import React, { useEffect, useState, lazy, Suspense } from "react";
import { createRoot } from "react-dom/client";
import {
  Layers,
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
} from "lucide-react";
import "@fontsource-variable/inter/index.css";
import "@xyflow/react/dist/style.css";
import "./style.css";
import { exportRun } from "./export";
import { samples } from "./samples";
import { milestones, at, title } from "./timeline";
import { Mark, modelName } from "./ui";
const Graph = lazy(() => import("./Graph"));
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
  Overview: LayoutDashboard,
  Usage: ChartNoAxesColumn,
  History,
};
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
function Workspace({ run, cursor, seek, events, count, steps, initialPane }) {
  const [playing, play] = useState(false),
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
    const timer = setTimeout(() => seek(count + 1), 1000);
    return () => clearTimeout(timer);
  }, [playing, count, events.length]);
  function inspect(id) {
    pick(id);
    setMobile("Inspector");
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
              {run.turnCount && <small>{run.turnCount} linked turns</small>}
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
          {steps.map((s) => (
            <button
              key={s.id}
              className="step"
              aria-pressed={active.id === s.id}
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
          ))}
        </aside>
        <div className="graph">
          <div className="hint">
            {run.steps.length === 1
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
            <Graph steps={steps} pick={inspect} active={active.id} />
          </Suspense>
        </div>
        <aside className="inspector">
          <h3>
            <PanelRight size={16} />
            Agent inspector
          </h3>
          <h2>{active.label}</h2>
          <div className="state">
            <Mark state={active.status} />
            {active.status}
          </div>
          {active.turn && (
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
    [tab, go] = useState("Canvas"),
    [cursor, seek] = useState(null);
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
  const run = data.find((r) => r.id === id) || data[0];
  const events = tab === "Canvas" && run ? milestones(run) : [];
  const count = Math.min(cursor ?? events.length, events.length);
  const isReplay = tab === "Canvas" && cursor !== null;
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
    setId(id);
    setInitialPane(tab === "History" ? "Graph" : "Steps");
    seek(null);
    go("Canvas");
  }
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
      <div className="bar">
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
            <div className="bar-actions">
              <button
                aria-label="Export full run as HTML"
                title="Export full run as HTML"
                onClick={() => exportRun(run)}
              >
                <Download size={15} />
              </button>
              <RunStatus status={runStatus} steps={steps} />
            </div>
          </>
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
      ) : !run ? (
        <section className="empty">
          <Workflow size={40} />
          <h1>No Hstack runs yet</h1>
          <p>
            Run an Hstack workflow, use a delivery or design skill, or delegate
            work in T3. Recorded activity will appear here.
          </p>
          <a className="primary" href="?demo">
            Explore sample runs <ChevronRight size={16} />
          </a>
        </section>
      ) : (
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
      )}
    </main>
  );
}
createRoot(document.getElementById("root")).render(<App />);
