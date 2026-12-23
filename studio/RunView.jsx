import React, { Suspense, lazy, useEffect, useState } from "react";
import {
  ArrowLeft,
  ArrowUpRight,
  Download,
  History,
  Pause,
  Play,
  Settings2,
  SkipBack,
  SkipForward,
  X,
} from "lucide-react";
import { exportRun } from "./export";
import { at, milestones, replayPosition } from "./timeline";
import { agentsOf, isFailure, isLive, runName, stepName } from "./summary.js";
import { count, dateTime, elapsed } from "./format.js";
import { modelName } from "./models.js";
import { Model, Status, statusName, useAccountName, useNow } from "./ui.jsx";
import Tracks from "./Tracks.jsx";
import { Breakdown, Reviews } from "./Insights.jsx";
const Graph = lazy(() => import("./Graph"));

const views = ["Tracks", "Map", "Reviews", "Breakdown"];

function Facts({ items }) {
  return (
    <dl>
      {items.map(
        ([label, value]) =>
          value != null &&
          value !== "" && (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ),
      )}
    </dl>
  );
}

function About({ run, steps, inspect, replaying }) {
  const agents = agentsOf({ ...run, steps });
  const crew = new Map();
  for (const step of agents) {
    const key = modelName(step);
    if (!crew.has(key)) crew.set(key, { step, agents: 0 });
    crew.get(key).agents++;
  }
  const failed = steps.filter(isFailure);
  return (
    <>
      <h2>About this run</h2>
      <Facts
        items={[
          ["Started", dateTime(run.start)],
          ["Finished", isLive(run) || replaying ? null : dateTime(run.end)],
          ["Workflow", run.title],
          [
            "Turns",
            run.turnCount && steps.filter((s) => s.turn && !s.parentId).length,
          ],
        ]}
      />
      {run.evidence && (
        <p className="quiet">
          {run.confidence === "inferred" ? "Workflow inferred from: " : ""}
          {run.evidence.replace(/\.$/, "")}.
        </p>
      )}
      {crew.size > 0 && (
        <>
          <h3>Agents</h3>
          <ul className="crew">
            {[...crew.values()]
              .sort((a, b) => b.agents - a.agents)
              .map(({ step, agents: n }) => (
                <li key={modelName(step)}>
                  <Model step={step} />
                  <b>{n}</b>
                </li>
              ))}
          </ul>
        </>
      )}
      {failed.length > 0 && (
        <>
          <h3>Failed or interrupted</h3>
          <ul className="plain">
            {failed.map((step) => (
              <li key={step.id}>
                <button onClick={() => inspect(step.id)}>
                  <strong>{stepName(step)}</strong>
                  <span className="quiet">
                    {step.failure || statusName(step.status)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      <p className="quiet">Select a track to see one agent.</p>
    </>
  );
}

function StepDetails({ step, run, now, close, showOnMap, replayFrom }) {
  const account = useAccountName();
  const from = (source) =>
    Object.keys(step.attribution ?? {})
      .filter((key) => step.attribution[key] === source && step[key])
      .join(", ");
  const previous = run.steps.find((s) => s.id === step.continuationId);
  return (
    <>
      <div className="inspector-head">
        <Status status={step.request ? "waiting" : step.status} />
        <button className="icon" aria-label="Close details" onClick={close}>
          <X size={18} />
        </button>
      </div>
      <h2>{stepName(step)}</h2>
      {step.failure && <p className="bad">{step.failure}</p>}
      {step.request && (
        <p>
          Waiting for your {step.request.kind} since{" "}
          {dateTime(step.request.since)}
        </p>
      )}
      <p className="outcome">
        {step.summary ||
          (isLive(step)
            ? "Still working."
            : step.failure
              ? null
              : "T3 did not record an outcome for this step.")}
      </p>
      <Facts
        items={[
          ["Model", <Model step={step} />],
          ["Effort", step.effort],
          ["Account", account(step.account)],
          ["Kind of work", step.assignment?.name],
          ["Continues", previous && stepName(previous)],
          ["Started", dateTime(step.start)],
          [
            "Duration",
            step.end || isLive(step) ? elapsed(step, now) : "Not recorded",
          ],
          ["Attempts", step.attempts > 1 ? step.attempts : null],
          ["Planned, not confirmed", from("plan")],
          ["From conversation defaults", from("thread")],
        ]}
      />
      {step.capacity?.length > 0 && (
        <>
          <h3>Capacity when routed</h3>
          <Facts
            items={step.capacity.map((a) => [
              account(a.instanceId),
              `${a.fiveHourRemaining ?? "?"}% of 5 hours, ${a.weeklyRemaining ?? "?"}% of week`,
            ])}
          />
        </>
      )}
      <div className="inspector-actions">
        {step.threadUrl && (
          <a className="button" href={step.threadUrl}>
            Open in T3
            <ArrowUpRight size={15} />
          </a>
        )}
        <button className="button" onClick={showOnMap}>
          Show on map
        </button>
        <button className="button" onClick={replayFrom}>
          Replay from here
        </button>
      </div>
    </>
  );
}

function Transport({ events, position, cursor, seek, playing, play, close }) {
  const [speed, setSpeed] = useState(1);
  const current = events[position - 1];
  useEffect(() => {
    if (!playing) return;
    if (position >= events.length) {
      play(false);
      return;
    }
    const timer = setTimeout(() => seek(position + 1), 1000 / speed);
    return () => clearTimeout(timer);
  }, [playing, position, events.length, speed]);
  function move(next) {
    play(false);
    seek(next);
  }
  return (
    <footer className="transport" aria-label="Replay">
      <button
        className="icon"
        aria-label="Previous event"
        disabled={position <= 1}
        onClick={() => move(position - 1)}
      >
        <SkipBack size={18} />
      </button>
      <button
        className="icon primary"
        aria-label={playing ? "Pause replay" : "Play replay"}
        onClick={() => {
          if (position === events.length) seek(1);
          play(!playing);
        }}
      >
        {playing ? <Pause size={18} /> : <Play size={18} />}
      </button>
      <button
        className="icon"
        aria-label="Next event"
        disabled={position >= events.length}
        onClick={() => move(position + 1)}
      >
        <SkipForward size={18} />
      </button>
      <span className="transport-text">
        <span className="quiet">
          Event {position} of {events.length}
        </span>
        <span>
          {current &&
            stepName(current.step) +
              " " +
              (current.done
                ? statusName(current.step.status).toLowerCase()
                : "started")}
        </span>
      </span>
      <input
        type="range"
        aria-label="Replay position"
        min="1"
        max={events.length}
        value={position}
        onChange={(e) => move(Number(e.target.value))}
      />
      <select
        aria-label="Replay speed"
        value={speed}
        onChange={(e) => setSpeed(Number(e.target.value))}
      >
        {[1, 2, 4].map((n) => (
          <option key={n} value={n}>
            {n}×
          </option>
        ))}
      </select>
      <button
        className="button"
        disabled={cursor === null}
        onClick={() => move(null)}
      >
        Latest
      </button>
      <button className="icon" aria-label="Close replay" onClick={close}>
        <X size={18} />
      </button>
    </footer>
  );
}

export default function RunView({
  run,
  initialStep,
  back,
  canManage,
  connected,
  manage,
  onReplaying,
}) {
  const [view, setView] = useState("Tracks");
  const [selected, select] = useState(initialStep ?? null);
  const [replaying, setReplaying] = useState(false);
  const [anchor, setAnchor] = useState(null);
  const [playing, play] = useState(false);
  const [grouped, setGrouped] = useState(false);
  const [focused, focus] = useState(false);
  const live = isLive(run) || run.steps.some(isLive);
  const now = useNow(live);
  const events = milestones(run);
  // A reconnect can insert earlier milestones. Keep a paused event anchored.
  const cursor = replaying ? replayPosition(events, anchor, run.id) : null;
  const position = cursor ?? events.length;
  const steps = cursor === null ? run.steps : at(events, cursor);
  const current = events[position - 1];
  const step = steps.find((s) => s.id === selected);
  // The map always has a current step, even before one is chosen.
  const active =
    step ??
    (cursor === null
      ? steps[0]
      : (steps.find((s) => s.id === current?.step.id) ?? steps.at(-1)));
  const inPast = cursor !== null;
  useEffect(() => onReplaying(inPast), [inPast]);
  useEffect(() => {
    if (!selected) return;
    const close = (event) => {
      if (event.key === "Escape" && !document.querySelector("dialog[open]"))
        select(null);
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [selected]);

  function seek(n) {
    const event = n && events[n - 1];
    setAnchor(
      event
        ? {
            run: run.id,
            id: event.step.id,
            done: event.done,
            time: event.time,
          }
        : null,
    );
  }
  function inspect(id) {
    play(false);
    select(id);
  }
  function openReplay(position) {
    select(null);
    setReplaying(true);
    seek(position);
  }
  function closeReplay() {
    play(false);
    seek(null);
    setReplaying(false);
  }
  function replayFrom(id) {
    const start = events.findIndex((e) => !e.done && e.step.id === id);
    if (start < 0) return;
    openReplay(start + 1);
    play(true);
  }
  // Do not show the final outcome before replay reaches it.
  const lead = run.threadId && !run.turnCount && steps.find((s) => !s.parentId);
  const status =
    inPast && cursor < events.length ? lead?.status || "running" : run.status;
  const agents = agentsOf({ ...run, steps });
  const tally = ["failed", "interrupted"].flatMap((state) => {
    const n = agents.filter((s) => s.status === state).length;
    return n ? [n + " " + state] : [];
  });
  const motion = playing || (!inPast && steps.some(isLive));
  const time = inPast ? current?.time : undefined;
  return (
    <div className="run-view">
      <header className="run-head">
        <button className="text-button back" onClick={back}>
          <ArrowLeft size={16} />
          All runs
        </button>
        <h1>{runName(run)}</h1>
        <div className="run-meta">
          <Status status={status} />
          <span>{run.project || "No project"}</span>
          <span>{run.title}</span>
          <span>
            {elapsed(inPast ? { start: run.start, end: time } : run, now) ??
              "Duration not recorded"}
          </span>
          {agents.length > 0 && <span>{count(agents.length, "agent")}</span>}
          {tally.length > 0 && <span className="bad">{tally.join(", ")}</span>}
        </div>
        <div className="run-actions">
          {canManage && (
            <button
              className="button execution-trigger"
              disabled={!connected || inPast}
              title={
                connected && !inPast
                  ? undefined
                  : "Connect to T3 and return to Latest to manage this run."
              }
              onClick={manage}
            >
              <Settings2 size={15} />
              Manage
            </button>
          )}
          {run.threadUrl && (
            <a className="button" href={run.threadUrl}>
              Open in T3
              <ArrowUpRight size={15} />
            </a>
          )}
          {events.length > 1 && (
            <button
              className="button"
              aria-pressed={replaying}
              onClick={() => (replaying ? closeReplay() : openReplay(1))}
            >
              <History size={15} />
              Replay
            </button>
          )}
          <button
            className="button"
            title="Download an offline page. It leaves out titles, accounts and quota."
            onClick={() => exportRun(run)}
          >
            <Download size={15} />
            Export
          </button>
        </div>
      </header>
      {!steps.length ? (
        <p className="run-empty">Waiting for the first recorded step.</p>
      ) : (
        <div className="run-body" data-details={!!step}>
          <div className="run-main">
            <div className="view-bar">
              <div className="tabs" role="group" aria-label="Run view">
                {views.map((name) => (
                  <button
                    key={name}
                    aria-pressed={view === name}
                    onClick={() => setView(name)}
                  >
                    {name}
                  </button>
                ))}
              </div>
              {view === "Map" && (
                <div className="map-tools">
                  <label>
                    <input
                      type="checkbox"
                      checked={grouped}
                      onChange={(e) => setGrouped(e.target.checked)}
                    />
                    {run.threadId ? "Group by turn" : "Group by stage"}
                  </label>
                  <label>
                    <input
                      type="checkbox"
                      checked={focused}
                      onChange={(e) => focus(e.target.checked)}
                    />
                    Highlight path
                  </label>
                </div>
              )}
            </div>
            {view === "Tracks" && (
              <Tracks
                steps={steps}
                active={step?.id}
                pick={inspect}
                until={inPast ? Date.parse(time) : live ? now : undefined}
                playhead={inPast ? Date.parse(time) : undefined}
              />
            )}
            {view === "Map" && (
              <div className="graph">
                <Suspense fallback={<p>Arranging the map…</p>}>
                  <Graph
                    steps={steps}
                    pick={inspect}
                    active={active.id}
                    motion={motion}
                    grouped={grouped}
                    focusId={focused ? active.id : null}
                  />
                </Suspense>
                <p className="hint">
                  {run.threadId
                    ? "Lines show recorded delegation. Heavy lines continue the conversation."
                    : "Order is inferred from start and end times. Dashed lines are fixes and retries."}
                </p>
              </div>
            )}
            {view === "Reviews" && (
              <Reviews
                steps={steps}
                active={step?.id}
                pick={inspect}
                time={time}
              />
            )}
            {view === "Breakdown" && <Breakdown steps={steps} time={time} />}
          </div>
          <aside className="inspector" aria-label="Details">
            {step ? (
              <StepDetails
                step={step}
                run={run}
                now={now}
                close={() => select(null)}
                showOnMap={() => {
                  focus(true);
                  setGrouped(false);
                  setView("Map");
                }}
                replayFrom={() => replayFrom(step.id)}
              />
            ) : (
              <About
                run={run}
                steps={steps}
                inspect={inspect}
                replaying={inPast}
              />
            )}
          </aside>
        </div>
      )}
      {replaying && (
        <Transport
          events={events}
          position={position}
          cursor={cursor}
          seek={seek}
          playing={playing}
          play={play}
          close={closeReplay}
        />
      )}
    </div>
  );
}
