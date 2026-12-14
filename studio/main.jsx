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
function Directory({ runs, open, tab }) {
  const [query, search] = useState(""),
    [filter, set] = useState("All");
  const matches = runs.filter(
    (r) =>
      (filter === "All" || r.status === filter) &&
      [r.title, title(r.workflow), r.id]
        .join(" ")
        .toLowerCase()
        .includes(query.toLowerCase()),
  );
  return (
    <section>
      <h1>{tab}</h1>
      {tab === "Overview" && (
        <div className="metrics">
          {Object.entries({
            "Active runs": runs.filter((r) => !r.end).length,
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
          placeholder="Search runs or workflows"
          value={query}
          onChange={(e) => search(e.target.value)}
        />
        <select
          aria-label="Status"
          value={filter}
          onChange={(e) => set(e.target.value)}
        >
          {["All", ...new Set(runs.map((r) => r.status))].map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
      </div>
      {matches.map((r) => (
        <button
          className="row"
          key={r.id}
          onClick={() => open(r.id, tab === "History")}
        >
          <Mark state={r.status} />
          <span>
            <strong>{r.title || r.id}</strong>
            <small>
              {title(r.workflow)} · {date(r.start)}
            </small>
          </span>
          {r.status}
          <ChevronRight size={16} />
        </button>
      ))}
      {!matches.length && <p>No matching runs.</p>}
    </section>
  );
}
function Workspace({ run, replay }) {
  const events = milestones(run);
  const [cursor, seek] = useState(replay ? 1 : null),
    [playing, play] = useState(false),
    [selected, pick] = useState(null),
    [mobile, setMobile] = useState("Steps");
  const count = Math.min(cursor ?? events.length, events.length);
  const steps = cursor === null ? run.steps : at(events, count);
  const current = events[count - 1];
  const active =
    steps.find((s) => s.id === selected) ||
    steps.find((s) => s.id === current?.step.id) ||
    steps.at(-1);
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
            Inferred order · dashed = fix, retry, fallback or revision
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
  const [id, setId] = useState(null),
    [tab, go] = useState("Canvas"),
    [replay, setReplay] = useState(false);
  useEffect(() => {
    if (demo) return;
    const stream = new EventSource("/events");
    stream.onmessage = (e) => {
      const msg = JSON.parse(e.data);
      if (msg.runs) update(msg.runs);
      setStatus(msg.error || "Connected");
    };
    stream.onerror = () => setStatus("Disconnected · Reconnecting…");
    return () => stream.close();
  }, []);
  const run = data.find((r) => r.id === id) || data[0];
  useEffect(() => {
    if (run && run.id !== id) setId(run.id);
  }, [run, id]);
  function open(id, replay = false) {
    setId(id);
    setReplay(replay);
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
                  {r.title || r.id} · {date(r.start)}
                </option>
              ))}
            </select>
            <div className="state">
              <button
                aria-label="Export full run as HTML"
                title="Export full run as HTML"
                onClick={() => exportRun(run)}
              >
                <Download size={15} />
              </button>
              <Mark state={run.status} />
              {run.status}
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
      ) : !run ? (
        <section className="empty">
          <Workflow size={40} />
          <h1>No Hstack runs yet</h1>
          <p>
            Start Task Delivery, Project Delivery or Design Studio as a scripted
            workflow in T3. Recorded steps will appear here.
          </p>
          <a className="primary" href="?demo">
            Explore sample runs <ChevronRight size={16} />
          </a>
        </section>
      ) : tab === "Canvas" ? (
        <>
          <h1 className="sr-only">
            Execution canvas for {run.title || run.id}
          </h1>
          <Workspace key={run.id} run={run} replay={replay} />
        </>
      ) : (
        <Directory tab={tab} runs={data} open={open} />
      )}
    </main>
  );
}
createRoot(document.getElementById("root")).render(<App />);
