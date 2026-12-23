import React from "react";
import { ArrowUpRight, X } from "lucide-react";
import {
  agentsOf,
  attention,
  isFailure,
  isLive,
  limitedAccounts,
  runName,
  stepName,
} from "./summary.js";
import { ago, count, dateTime, elapsed } from "./format.js";
import {
  Legend,
  Mark,
  MiniTracks,
  Model,
  Status,
  useAccountName,
  useNow,
} from "./ui.jsx";
import { RunRow } from "./Runs.jsx";

function LiveRun({ run, open, now }) {
  const working = run.steps.filter(isLive);
  const agents = agentsOf(run);
  const done = agents.filter((s) => !isLive(s)).length;
  // Show delegated work first. The main agent matters when it works alone.
  const delegated = working.filter((s) => s.parentId);
  const shown = delegated.length ? delegated : working;
  return (
    <article className="live-run">
      <button className="live-open" onClick={() => open(run.id)}>
        <strong>{runName(run)}</strong>
        <span className="facts">
          <span>{run.project || "No project"}</span>
          <span>{run.title}</span>
          <span>{elapsed(run, now)} elapsed</span>
          {agents.length > 0 && (
            <span>
              {done} of {count(agents.length, "agent")} finished
            </span>
          )}
        </span>
        <MiniTracks steps={run.steps} until={now} />
      </button>
      <ul>
        {shown.slice(0, 6).map((step) => (
          <li key={step.id}>
            <button onClick={() => open(run.id, step.id)}>
              <Mark state={step.request ? "waiting" : step.status} />
              <span>
                {step.parentId || run.source === "workflow"
                  ? stepName(step)
                  : "Main agent"}
              </span>
              <Model step={step} />
              <span className="quiet">{elapsed(step, now)}</span>
            </button>
          </li>
        ))}
      </ul>
      {shown.length > 6 && (
        <p className="quiet">{count(shown.length - 6, "more agent")} working</p>
      )}
    </article>
  );
}

export default function Now({ runs, open, dismissed, dismiss, showRuns }) {
  const live = runs.filter(isLive);
  const now = useNow(live.length > 0);
  const items = attention(runs, dismissed, now);
  const requests = items.filter((i) => i.kind === "request").length;
  const working = live.flatMap((r) => {
    const busy = r.steps.filter((s) => isLive(s) && s.parentId);
    const agents = busy.length ? busy : r.steps.filter(isLive).slice(0, 1);
    return agents.filter((s) => !s.request && s.status !== "waiting");
  }).length;
  const recent = runs.filter((r) => !isLive(r)).slice(0, 8);
  const limited = limitedAccounts(runs, now);
  const name = useAccountName();
  const failedAgents = recent
    .flatMap((run) =>
      agentsOf(run)
        .filter(isFailure)
        .map((step) => ({ run, step })),
    )
    .filter(({ step }) => now - Date.parse(step.end) < 86400000);
  return (
    <section className="page now">
      <header className="page-head">
        <h1>
          {working || !requests
            ? working
              ? count(working, "agent") + " working"
              : "Nothing running"
            : count(requests, "request")}
          {requests > 0 &&
            (working ? `, ${requests}` : "") + " waiting for you"}
        </h1>
        <Legend />
      </header>
      {items.length > 0 && (
        <section aria-labelledby="attention">
          <h2 id="attention">Needs you</h2>
          <ul className="attention">
            {items.map((item) => (
              <li key={item.id} data-kind={item.kind}>
                <Mark state={item.kind === "request" ? "waiting" : "failed"} />
                <button
                  className="attention-main"
                  onClick={() => open(item.run.id, item.step?.id)}
                >
                  <strong>{item.reason}</strong>
                  <span>
                    {runName(item.run)}
                    {item.step?.parentId && ", " + stepName(item.step)}
                  </span>
                </button>
                <span className="quiet">{ago(item.since, now)}</span>
                {(item.step?.threadUrl || item.run.threadUrl) && (
                  <a
                    className="button"
                    href={item.step?.threadUrl || item.run.threadUrl}
                  >
                    {item.kind === "request" ? "Answer in T3" : "Open in T3"}
                    <ArrowUpRight size={15} />
                  </a>
                )}
                {item.kind === "stopped" && (
                  <button
                    className="icon"
                    aria-label={"Dismiss " + runName(item.run)}
                    title="Dismiss"
                    onClick={() => dismiss(item.id)}
                  >
                    <X size={16} />
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      {live.length > 0 && (
        <section aria-labelledby="live">
          <h2 id="live">Running</h2>
          <div className="live-list">
            {live.map((run) => (
              <LiveRun key={run.id} run={run} open={open} now={now} />
            ))}
          </div>
        </section>
      )}
      <div className="now-columns">
        <section aria-labelledby="recent">
          <h2 id="recent">Recently finished</h2>
          {recent.map((run) => (
            <RunRow key={run.id} run={run} open={open} now={now} />
          ))}
          {!recent.length && <p>No finished runs yet.</p>}
          {recent.length > 0 && (
            <button className="button" onClick={showRuns}>
              See all runs
            </button>
          )}
        </section>
        <div className="now-side">
          <section aria-labelledby="limits">
            <h2 id="limits">Accounts at their limit</h2>
            {limited.length ? (
              <ul className="plain">
                {limited.map(({ account, end }) => (
                  <li key={account}>
                    <strong>{name(account)}</strong>
                    <span className="quiet">
                      Last refused {ago(new Date(end), now)}, with no completed
                      work since
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="quiet">
                No account is stuck at a usage limit in the loaded runs.
              </p>
            )}
          </section>
          <section aria-labelledby="failures">
            <h2 id="failures">Agents that failed today</h2>
            {failedAgents.length ? (
              <ul className="plain">
                {failedAgents.slice(0, 6).map(({ run, step }) => (
                  <li key={run.id + step.id}>
                    <button onClick={() => open(run.id, step.id)}>
                      <strong>{stepName(step)}</strong>
                      <span className="quiet">
                        {step.failure || "Reason not recorded"},{" "}
                        {dateTime(step.end)}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="quiet">None in the last 24 hours.</p>
            )}
          </section>
        </div>
      </div>
    </section>
  );
}
