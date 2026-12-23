import React from "react";
import { buildInsights } from "./insights.js";
import { stepName } from "./summary.js";
import { duration } from "./format.js";
import { family, modelLabel } from "./models.js";
import { Mark, statusName, useAccountName } from "./ui.jsx";
import "./insights.css";

function StepButton({ step, active, pick, children }) {
  return (
    <button
      type="button"
      className="insights-step"
      aria-pressed={active === step.id}
      onClick={() => pick(step.id)}
    >
      <span>{stepName(step)}</span>
      {children}
    </button>
  );
}

function ReviewList({ reviews, active, pick }) {
  return (
    <div className="insights-panel">
      <h2>Review and corrections</h2>
      {reviews.length ? (
        <>
          <p className="insights-note">
            Stages come from step names and delegation titles. The order alone
            does not prove that one round caused the next.
          </p>
          <ol className="insights-trace">
            {reviews.map((step) => (
              <li key={step.id}>
                <small className="insights-stage">
                  {step.stage}
                  {step.inferredLoop && ", likely after a correction"}
                  {step.revision &&
                  !step.verdict?.toUpperCase().includes(step.revision)
                    ? `, revision ${step.revision}`
                    : ""}
                  {step.stage === "Vote" && !step.revision
                    ? ", revision not recorded"
                    : ""}
                </small>
                <StepButton step={step} active={active} pick={pick} />
                {step.verdict ? (
                  <p>{step.verdict}</p>
                ) : (
                  ["Vote", "Review", "Recheck"].includes(step.stage) && (
                    <p className="insights-note">Verdict not recorded</p>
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
          No reviews or corrections recorded so far.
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
                    {attempt ? `${attempt}, ` : ""}
                    {attempt
                      ? statusName(step.status).toLowerCase()
                      : statusName(step.status)}
                  </small>
                </StepButton>
              </div>
              {(step.failure || step.summary) && (
                <p>{step.failure || step.summary}</p>
              )}
              {failed && !step.failure && !step.summary && (
                <p className="insights-note">T3 did not record a reason.</p>
              )}
              {step.attempts > 1 && (
                <p className="insights-note">
                  {step.attempts} recorded attempts share this step.
                </p>
              )}
              {related.map(({ step: target, relationship, evidence }) => (
                <div className="insights-link" key={target.id}>
                  <small>
                    {relationship} ({evidence})
                  </small>
                  <StepButton step={target} active={active} pick={pick} />
                </div>
              ))}
              {!related.length && (
                <p className="insights-note">No retry or related step found.</p>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="insights-note">Nothing has failed or needed a retry.</p>
      )}
    </div>
  );
}

const sourceNames = {
  observed: "Seen running",
  turn: "Set for the turn",
  selection: "Selected, not confirmed",
  thread: "Conversation default",
  planned: "Planned, not confirmed",
  unverified: "Not confirmed",
  unavailable: "Not recorded",
};

function BreakdownTables({ breakdowns }) {
  const account = useAccountName();
  const label = {
    Model: modelLabel,
    Effort: (value) => value,
    "Provider account": account,
  };
  return (
    <div className="insights-panel">
      <h2>Where the time went</h2>
      <p className="insights-note">
        Every step counts, including main turns. Overlapping work adds up, so
        totals can exceed the length of the run.
      </p>
      <div className="insights-breakdowns">
        {Object.entries(breakdowns).map(([field, items]) => (
          <table key={field}>
            <caption>
              {field === "Provider account" ? "Account" : field}
            </caption>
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
                      {field === "Model" && (
                        <i className="swatch" data-model={family(value)} />
                      )}
                      {value ? label[field](value) : "Not recorded"}
                      {value && <small>{sourceNames[source]}</small>}
                    </th>
                    <td>{count}</td>
                    <td>
                      {measured ? duration(ms) : "Not recorded"}
                      {measured > 0 && measured < count && (
                        <small>{`${measured} of ${count} timed`}</small>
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

export function Reviews({ steps, active, pick, time }) {
  const { reviews, recoveries } = buildInsights(steps, { time });
  return (
    <div className="insights">
      <ReviewList reviews={reviews} active={active} pick={pick} />
      <Recoveries recoveries={recoveries} active={active} pick={pick} />
    </div>
  );
}

export function Breakdown({ steps, time }) {
  const { breakdowns } = buildInsights(steps, { time });
  return <BreakdownTables breakdowns={breakdowns} />;
}
