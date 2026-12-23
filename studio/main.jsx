import React, { useEffect, useState, lazy, Suspense } from "react";
import { createRoot } from "react-dom/client";
import {
  Activity,
  ChartNoAxesColumn,
  Eye,
  EyeOff,
  Moon,
  PencilRuler,
  Play,
  Rows3,
  Sun,
  SunMoon,
} from "lucide-react";
import "@fontsource-variable/archivo/wdth.css";
import "@xyflow/react/dist/style.css";
import "./style.css";
import { samples, sampleAccounts } from "./samples";
import { attention, isLive } from "./summary.js";
import { Accounts } from "./ui.jsx";
import Now from "./Now.jsx";
import Runs, { noFilters } from "./Runs.jsx";
import Models from "./Models.jsx";
import RunView from "./RunView.jsx";
import {
  LaunchDialog,
  ManageDialog,
  launchReceipt,
  clearLaunchReceipt,
  manageable,
} from "./Execution.jsx";
const Designer = lazy(() => import("./Designer.jsx"));

const tabs = {
  now: ["Now", Activity],
  runs: ["Runs", Rows3],
  models: ["Models", ChartNoAxesColumn],
  designer: ["Designer", PencilRuler],
};
// Bookmarks from earlier versions of Studio still open the matching page.
const earlier = { overview: "now", history: "runs", usage: "models" };

function readRoute() {
  const [name, ...rest] = location.hash.slice(1).split("/");
  if (name === "run" && rest.length) {
    try {
      return { tab: "run", id: decodeURIComponent(rest.join("/")) };
    } catch {
      return { tab: "runs" };
    }
  }
  const tab = earlier[name] ?? name;
  return { tab: Object.hasOwn(tabs, tab) ? tab : "now" };
}

function stored(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
}
function store(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // The choice still applies until this page closes.
  }
}

const themes = {
  system: ["Match system", SunMoon],
  light: ["Light", Sun],
  dark: ["Dark", Moon],
};
function applyTheme(theme) {
  if (theme === "system") delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = theme;
}
const savedTheme = stored("hstack.theme", "system");
const firstTheme = Object.hasOwn(themes, savedTheme) ? savedTheme : "system";
applyTheme(firstTheme);

const withoutNames = (runs) =>
  runs.map((run) => ({
    ...run,
    name: undefined,
    steps: run.steps.map((step) => ({ ...step, name: undefined })),
  }));

function App() {
  const demo = location.search === "?demo";
  const [data, update] = useState(demo ? samples : null);
  const [status, setStatus] = useState(demo ? "Sample data" : "Connecting…");
  const [server, setServer] = useState({
    accounts: demo ? sampleAccounts : {},
    execution: false,
  });
  const [limit, setLimit] = useState(100);
  const [history, setHistory] = useState({ limit: 100, hasMore: false });
  const [filters, setFilters] = useState(noFilters);
  const [route, setRoute] = useState(readRoute);
  const [step, setStep] = useState(null);
  const [visited, setVisited] = useState(route.tab === "designer");
  const [theme, setTheme] = useState(firstTheme);
  const [hideNames, setHideNames] = useState(() =>
    stored("hstack.hide-titles", false),
  );
  const [dismissed, setDismissed] = useState(
    () => new Set(demo ? [] : stored("hstack.dismissed", [])),
  );
  const [replaying, setReplaying] = useState(false);
  const [launch, setLaunch] = useState(null);
  const [pendingRun, setPendingRun] = useState(() =>
    demo ? null : (launchReceipt()?.runId ?? null),
  );
  const [manageId, setManageId] = useState(null);

  useEffect(() => {
    function restore() {
      const next = readRoute();
      if (next.tab === "designer") setVisited(true);
      setManageId(null);
      setStep(null);
      setRoute(next);
    }
    window.addEventListener("popstate", restore);
    window.addEventListener("hashchange", restore);
    return () => {
      window.removeEventListener("popstate", restore);
      window.removeEventListener("hashchange", restore);
    };
  }, []);
  function go(tab, id, stepId = null) {
    const hash =
      tab === "now" ? "" : "#" + tab + (id ? "/" + encodeURIComponent(id) : "");
    if (hash !== location.hash)
      window.history.pushState(
        null,
        "",
        location.pathname + location.search + hash,
      );
    if (tab === "designer") setVisited(true);
    setManageId(null);
    setStep(stepId);
    setRoute({ tab, id });
    document.querySelector(".content")?.scrollTo(0, 0);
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
        setServer({
          accounts: msg.accounts ?? {},
          execution: msg.execution === true,
        });
      }
      setStatus(msg.error || "Connected");
    };
    stream.onerror = () => setStatus("Disconnected. Reconnecting…");
    return () => stream.close();
  }, [demo, limit]);

  const loaded = data ?? [];
  const runs = hideNames ? withoutNames(loaded) : loaded;
  const run =
    route.tab === "run" ? runs.find((r) => r.id === route.id) : undefined;
  const connected = status === "Connected";
  const open = (id, stepId) => go("run", id, stepId);
  useEffect(() => {
    if (!pendingRun || !loaded.some((r) => r.id === pendingRun)) return;
    clearLaunchReceipt(pendingRun);
    setPendingRun(null);
    open(pendingRun);
  }, [data, pendingRun]);

  const active = loaded.filter(isLive).length;
  const waiting = attention(loaded, dismissed, Date.now()).filter(
    (item) => item.kind === "request",
  ).length;
  const section = route.tab === "run" ? "runs" : route.tab;
  const pageName = run
    ? run.name || run.title
    : (tabs[route.tab]?.[0] ?? "Run");
  useEffect(() => {
    document.title =
      (waiting ? `(${waiting}) ` : "") + pageName + " – Hstack Studio";
  }, [waiting, pageName]);

  function dismiss(id) {
    // Old entries no longer match a recent failure. Keep the list bounded.
    const next = new Set([...dismissed, id].slice(-200));
    setDismissed(next);
    if (!demo) store("hstack.dismissed", [...next]);
  }
  function cycleTheme() {
    const names = Object.keys(themes);
    const next = names[(names.indexOf(theme) + 1) % names.length];
    setTheme(next);
    applyTheme(next);
    store("hstack.theme", next);
  }
  const older = {
    hasMore: history.hasMore,
    loading: limit !== history.limit,
    loadOlder: () => setLimit(limit + 100),
  };
  const ThemeIcon = themes[theme][1];
  const canManage =
    server.execution && run?.source === "workflow" && manageable(run.status);
  const managed = manageId && run?.id === manageId;

  let page;
  if (route.tab === "designer") page = null;
  else if (!data)
    page = (
      <section className="page">
        <h1>{connected ? "Loading runs" : "Connecting to T3"}</h1>
        <p>Studio reads your local T3 history. It changes nothing there.</p>
      </section>
    );
  else if (route.tab === "models")
    page = (
      <Models runs={runs} accounts={server.accounts} demo={demo} {...older} />
    );
  else if (route.tab === "run")
    page = run ? (
      <RunView
        key={run.id + "/" + (step ?? "")}
        run={run}
        initialStep={step}
        back={() => go("runs")}
        canManage={canManage}
        connected={connected}
        manage={() => setManageId(run.id)}
        onReplaying={setReplaying}
      />
    ) : (
      <section className="page">
        <h1>This run is not loaded</h1>
        <p>
          It may be older than the runs shown here, or T3 may have deleted it.
        </p>
        {older.hasMore && (
          <button
            className="button"
            onClick={older.loadOlder}
            disabled={older.loading}
          >
            {older.loading ? "Loading older runs…" : "Load older runs"}
          </button>
        )}
      </section>
    );
  else if (!runs.length && !history.hasMore)
    page = (
      <section className="page">
        <h1>No runs yet</h1>
        <p>
          Delegate work in T3 or use a skill such as Task Delivery. The run
          appears here within a few seconds.
        </p>
        <a className="button" href="?demo">
          Look at sample runs
        </a>
      </section>
    );
  else if (route.tab === "runs")
    page = (
      <Runs
        runs={runs}
        open={open}
        filters={filters}
        change={setFilters}
        {...older}
      />
    );
  else
    page = (
      <Now
        runs={runs}
        open={open}
        dismissed={dismissed}
        dismiss={dismiss}
        showRuns={() => go("runs")}
      />
    );

  return (
    <Accounts value={server.accounts}>
      <div className="app">
        <div className="side">
          <a
            className="brand"
            href={demo ? "?demo" : "/"}
            onClick={(event) => {
              if (event.metaKey || event.ctrlKey || event.shiftKey) return;
              event.preventDefault();
              go("now");
            }}
          >
            <svg viewBox="0 0 28 20" width="28" height="20" aria-hidden="true">
              <rect width="17" height="4" rx="1.5" />
              <rect x="7" y="8" width="21" height="4" rx="1.5" />
              <rect x="3" y="16" width="13" height="4" rx="1.5" />
            </svg>
            Hstack Studio
          </a>
          <nav aria-label="Studio">
            {Object.entries(tabs).map(([key, [label, Icon]]) => {
              const badge = key === "now" ? waiting || active : 0;
              return (
                <button
                  key={key}
                  aria-current={section === key ? "page" : undefined}
                  onClick={() => go(key)}
                >
                  <Icon size={18} aria-hidden="true" />
                  {label}
                  {badge > 0 && (
                    <span
                      className="badge"
                      data-waiting={waiting > 0}
                      aria-label={
                        waiting ? waiting + " waiting" : active + " running"
                      }
                    >
                      {badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
          <div className="side-foot">
            {server.execution && (
              <button
                className="button execution-trigger"
                aria-label="Run workflow"
                disabled={!!pendingRun}
                title={
                  pendingRun ? "Waiting for the new run to appear." : undefined
                }
                onClick={() => setLaunch({})}
              >
                <Play size={15} />
                <span>Run workflow</span>
              </button>
            )}
            <button
              className="side-tool"
              aria-pressed={hideNames}
              title="Replace conversation and agent titles with generic names, for example while sharing your screen."
              onClick={() => {
                setHideNames(!hideNames);
                store("hstack.hide-titles", !hideNames);
              }}
            >
              {hideNames ? <EyeOff size={16} /> : <Eye size={16} />}
              <span>{hideNames ? "Titles hidden" : "Hide titles"}</span>
            </button>
            <button
              className="side-tool"
              aria-label={"Theme: " + themes[theme][0]}
              title="Change theme"
              onClick={cycleTheme}
            >
              <ThemeIcon size={16} />
              <span>{themes[theme][0]}</span>
            </button>
            <span className="connection" data-ok={connected || demo}>
              <i aria-hidden="true" />
              {demo ? (
                <a href="/">
                  <span className="wide">Sample data. </span>Return to T3
                </a>
              ) : connected ? (
                <span>Reading T3</span>
              ) : (
                <span>Not connected</span>
              )}
            </span>
          </div>
        </div>
        <main className="content" data-tab={route.tab}>
          {!demo && data && !connected && (
            <div role="alert" className="banner">
              {status} Showing the last data received.
            </div>
          )}
          {!demo && !data && !["Connecting…", "Connected"].includes(status) && (
            <div role="alert" className="banner">
              {status}
            </div>
          )}
          {visited && (
            <div className="designer-host" hidden={route.tab !== "designer"}>
              <Suspense fallback={<p>Opening Designer…</p>}>
                <Designer
                  visible={route.tab === "designer"}
                  onRun={
                    server.execution
                      ? (draft) => setLaunch({ draft })
                      : undefined
                  }
                  runDisabled={!!pendingRun}
                  runUnavailable="Waiting for the new run to appear."
                />
              </Suspense>
            </div>
          )}
          {page}
          {pendingRun && (
            <div className="execution-pending" role="status">
              Run accepted. Waiting for it to appear.
              <button
                className="button"
                onClick={() => {
                  clearLaunchReceipt(pendingRun);
                  setPendingRun(null);
                }}
              >
                Stop waiting, keep the run going
              </button>
            </div>
          )}
        </main>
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
        {managed && (
          <ManageDialog
            run={run}
            live={connected && !replaying}
            onClose={() => setManageId(null)}
          />
        )}
      </div>
    </Accounts>
  );
}
createRoot(document.getElementById("root")).render(<App />);
