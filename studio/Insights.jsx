import React, { useEffect, useState } from "react";
import { buildInsights, needsClock } from "./insights.js";
import { Mark, modelName } from "./ui";
import "./insights.css";

function duration(ms) {
  if (ms === 0) return "0s";
  if (ms < 1000) return "<1s";
  const seconds = Math.floor(ms / 1000);
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const remainder = seconds % 60;
  return [
    hours && hours + "h",
    minutes && minutes + "m",
    remainder && remainder + "s",
  ]
    .filter(Boolean)
    .join(" ");
}

function timing(step, live) {
  if (step.duration != null) return duration(step.duration);
  if (step.ongoing) return live ? "In progress" : "Open at cursor";
  return "Duration unavailable";
}

function StepButton({ step, active, pick, children }) {
  return (
    <button
      type="button"
      className="insights-step"
      aria-pressed={active === step.id}
      onClick={() => pick(step.id)}
    >
      <span>{step.label}</span>
      {children}
    </button>
  );
}

function Timeline({ timeline, live, active, pick }) {
  const { lanes, origin, span, untimed } = timeline;
  return (
    <div className="insights-panel">
      <h2>Step timing</h2>
      {lanes.length ? (
        <>
          <p className="insights-note">
            {lanes.length} {lanes.length === 1 ? "lane" : "lanes"} · Times
            relative to the first recorded start
          </p>
          <div className="insights-chart">
            <div className="insights-axis" aria-hidden="true">
              <span>0s</span>
              {span >= 4000 && <span>{duration(span / 2)}</span>}
              {span > 0 && <span>{duration(span)}</span>}
            </div>
            {lanes.map((lane, index) => (
              <div
                className="insights-lane"
                role="group"
                aria-label={`Lane ${index + 1}`}
                key={index}
              >
                {lane.map((step) => {
                  const metadata = [
                    step.status,
                    "starts at " + duration(step.start - origin),
                    timing(step, live),
                  ].join(" · ");
                  return (
                    <button
                      type="button"
                      className="insights-bar"
                      data-status={step.status}
                      data-open={step.ongoing}
                      data-point={step.width === 0}
                      data-end={step.offset > 50}
                      key={step.id}
                      style={{
                        "--offset": `${step.offset}%`,
                        "--width": `${step.width}%`,
                      }}
                      aria-pressed={active === step.id}
                      aria-label={`${step.label} · ${metadata}`}
                      title={`${step.label} · ${metadata}`}
                      onClick={() => pick(step.id)}
                    >
                      <span aria-hidden="true">{step.label}</span>
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        </>
      ) : (
        <p className="insights-note">
          No recorded start times at this position.
        </p>
      )}
      {(lanes.length > 0 || untimed.length > 0) && (
        <details
          className="insights-details"
          open={lanes.length ? undefined : true}
        >
          <summary>
            Step durations
            {untimed.length ? ` · ${untimed.length} without a start time` : ""}
          </summary>
          <ul className="insights-duration-list">
            {[
              ...lanes
                .flat()
                .sort((a, b) => a.start - b.start || a.index - b.index),
              ...untimed,
            ].map((step) => (
              <li key={step.id}>
                <StepButton step={step} active={active} pick={pick}>
                  <small>
                    {step.status.replaceAll("_", " ")} · {timing(step, live)}
                  </small>
                </StepButton>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

function Reviews({ reviews, active, pick }) {
  return (
    <div className="insights-panel">
      <h2>Review and corrections</h2>
      {reviews.length ? (
        <>
          <p className="insights-note">
            Stages can be inferred from workflow names or roles. Chronology
            alone leaves links between rounds uncertain.
          </p>
          <ol className="insights-trace">
            {reviews.map((step) => (
              <li key={step.id}>
                <small className="insights-stage">
                  {step.stage}
                  {step.inferredLoop && " · Inferred review loop"}
                  {step.revision &&
                  !step.verdict?.toUpperCase().includes(step.revision)
                    ? ` · Revision ${step.revision}`
                    : ""}
                  {step.stage === "Vote" && !step.revision
                    ? " · Revision unavailable"
                    : ""}
                </small>
                <StepButton step={step} active={active} pick={pick} />
                {step.verdict ? (
                  <p>{step.verdict}</p>
                ) : (
                  ["Vote", "Review", "Recheck"].includes(step.stage) && (
                    <p className="insights-note">Verdict unavailable</p>
                  )
                )}
                {step.linked && (
                  <div className="insights-link">
                    <small>
                      Recorded{" "}
                      {step.continuationId === step.linked.id
                        ? "previous turn"
                        : "parent"}
                    </small>
                    <StepButton
                      step={step.linked}
                      active={active}
                      pick={pick}
                    />
                  </div>
                )}
              </li>
            ))}
          </ol>
        </>
      ) : (
        <p className="insights-note">
          No review stages visible at this position.
        </p>
      )}
    </div>
  );
}

function Recoveries({ recoveries, active, pick }) {
  return (
    <div className="insights-panel">
      <h2>Failures and recovery</h2>
      {recoveries.length ? (
        <ul className="insights-trace">
          {recoveries.map(({ step, related, failed, attempt }) => (
            <li key={step.id}>
              <div className="insights-recovery-step">
                <span aria-hidden="true">
                  <Mark state={step.status} />
                </span>
                <StepButton step={step} active={active} pick={pick}>
                  <small>
                    {attempt ? `${attempt} · ${step.status}` : step.status}
                  </small>
                </StepButton>
              </div>
              {step.summary && <p>{step.summary}</p>}
              {failed && !step.summary && (
                <p className="insights-note">
                  Failure summary unavailable. Cause unknown.
                </p>
              )}
              {step.attempts > 1 && (
                <p className="insights-note">
                  {step.attempts} recorded attempts share this step.
                </p>
              )}
              {related.map(({ step: target, relationship, evidence }) => (
                <div className="insights-link" key={target.id}>
                  <small>
                    {relationship} · {evidence}
                  </small>
                  <StepButton step={target} active={active} pick={pick} />
                </div>
              ))}
              {!related.length && (
                <p className="insights-note">
                  No related steps identified at this position.
                </p>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="insights-note">
          No failures, retries or fallbacks visible at this position.
        </p>
      )}
    </div>
  );
}

const sourceNames = {
  observed: "Observed execution",
  turn: "Turn selection",
  selection: "Recorded selection",
  thread: "Thread defaults",
  planned: "Routing plan",
  unverified: "Execution unverified",
  unavailable: "Attribution unavailable",
};

function Breakdown({ breakdowns }) {
  return (
    <div className="insights-panel">
      <h2>Execution breakdown</h2>
      <p className="insights-note">
        Counts include all visible steps. Time sums recorded step durations,
        including overlap.
      </p>
      <div className="insights-breakdowns">
        {Object.entries(breakdowns).map(([field, items]) => (
          <table key={field}>
            <caption>{field}</caption>
            <thead>
              <tr>
                <th scope="col">
                  <span className="sr-only">{field} and evidence</span>
                </th>
                <th scope="col">Steps</th>
                <th scope="col">Recorded time</th>
              </tr>
            </thead>
            <tbody>
              {items.map(
                ({ key, source, value, count, measured, duration: ms }) => (
                  <tr key={key}>
                    <th scope="row">
                      {field === "Model" && value
                        ? modelName({ model: value })
                        : value || "Unavailable"}
                      {value && <small>{sourceNames[source]}</small>}
                    </th>
                    <td>{count}</td>
                    <td>
                      {measured ? duration(ms) : "—"}
                      {measured < count && (
                        <small>
                          {measured
                            ? `${measured} of ${count} timed`
                            : "Unavailable"}
                        </small>
                      )}
                    </td>
                  </tr>
                ),
              )}
              {!items.length && (
                <tr>
                  <td colSpan={3}>No visible steps</td>
                </tr>
              )}
            </tbody>
          </table>
        ))}
      </div>
    </div>
  );
}

export default function Insights({ steps, active, pick, time, live }) {
  const [now, setNow] = useState(Date.now);
  const ticking = live && needsClock(steps);
  useEffect(() => {
    if (!ticking) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [ticking]);
  const { timeline, reviews, recoveries, breakdowns } = buildInsights(steps, {
    time,
    live,
    now,
  });
  return (
    <div className="insights">
      <Timeline timeline={timeline} live={live} active={active} pick={pick} />
      <div className="insights-traces">
        <Reviews reviews={reviews} active={active} pick={pick} />
        <Recoveries recoveries={recoveries} active={active} pick={pick} />
      </div>
      <Breakdown breakdowns={breakdowns} />
    </div>
  );
}
