import React, { useEffect, useRef, useState } from "react";
import { validateDraft } from "./workflow.js";
import "./execution.css";

const workflows = {
  "project-delivery": "Project Delivery",
  "task-delivery": "Task Delivery",
  "design-studio": "Design Studio",
  "studio-designer": "Designer draft",
};
const tools = { figma: "Figma", penpot: "Penpot" };
const writers = { astra: "Astra", opus: "Opus" };
const disabledMessage = (
  <p role="status">
    Execution is disabled. Set <code>HSTACK_PARENT</code> to the supervising
    provider instance ID and start Studio with <code>npm run execute</code>.
  </p>
);
export const manageable = (status) =>
  ["running", "waiting", "paused"].includes(status);

const receiptKey = "hstack.studio.execution";
let receipt;

export function launchReceipt() {
  if (receipt !== undefined) return receipt;
  try {
    receipt = JSON.parse(sessionStorage.getItem(receiptKey));
  } catch {
    receipt = null;
  }
  return receipt;
}

function saveReceipt(value) {
  receipt = value;
  try {
    if (value) sessionStorage.setItem(receiptKey, JSON.stringify(value));
    else sessionStorage.removeItem(receiptKey);
  } catch {
    // Keep retry identity available for the lifetime of this page.
  }
}

export function clearLaunchReceipt(runId) {
  if (launchReceipt()?.runId === runId) saveReceipt(null);
}

class ExecutionError extends Error {
  constructor(message, rejected) {
    super(message);
    this.rejected = rejected;
  }
}

async function request(body) {
  const headers = { "X-Studio": "execution" };
  if (body) headers["Content-Type"] = "application/json";
  const res = await fetch("/execution", {
    method: body ? "POST" : "GET",
    headers,
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(45000),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data || data.error) {
    throw new ExecutionError(
      data?.error ||
        `Studio could not complete the request (HTTP ${res.status}).`,
      res.status >= 400 &&
        res.status < 500 &&
        ![408, 409].includes(res.status) &&
        typeof data?.error === "string",
    );
  }
  return data;
}

function useExecution(connected) {
  const [result, setResult] = useState(null);
  const [version, refresh] = useState(0);
  useEffect(() => {
    if (!connected) return;
    let current = true;
    setResult(null);
    request().then(
      (config) => current && setResult({ config }),
      (error) => current && setResult({ error: error.message }),
    );
    return () => {
      current = false;
    };
  }, [connected, version]);
  return { ...result, reload: () => refresh((n) => n + 1) };
}

function Sheet({ id, title, busy, onClose, children }) {
  const dialog = useRef(null);
  useEffect(() => {
    const node = dialog.current;
    node.showModal();
    return () => node.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      className="execution-sheet"
      aria-labelledby={id}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
    >
      <div className="execution-sheet-inner">
        <div className="execution-heading">
          <h2 id={id}>{title}</h2>
          <button type="button" onClick={onClose} disabled={busy}>
            Close
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

function ExecutionAvailability({ connection, execution }) {
  if (!connection)
    return <p role="status">Waiting for a live T3 connection.</p>;
  if (execution.error)
    return (
      <>
        <p role="alert">{execution.error}</p>
        <button type="button" onClick={execution.reload}>
          Try again
        </button>
      </>
    );
  if (!execution.config) return <p role="status">Checking execution…</p>;
  if (!execution.config.enabled) return disabledMessage;
  return null;
}

function SelectField({ label, name, value, options, onChange }) {
  return (
    <label>
      {label}
      <select name={name} value={value} onChange={onChange} required>
        <option value="">Choose {label.toLowerCase()}…</option>
        {Object.entries(options).map(([key, text]) => (
          <option key={key} value={key}>
            {text}
          </option>
        ))}
      </select>
    </label>
  );
}

function LaunchReview({ payload, project, provider }) {
  const { workflow, task, draft, tool, destination, writer } = payload;
  return (
    <>
      <dl className="execution-summary">
        <div>
          <dt>Workflow</dt>
          <dd>{workflows[workflow]}</dd>
        </div>
        <div>
          <dt>Project</dt>
          <dd>
            {project.title} ({project.id})
          </dd>
        </div>
        <div>
          <dt>Project root</dt>
          <dd>{project.root}</dd>
        </div>
        <div>
          <dt>Reserved provider</dt>
          <dd>{provider}</dd>
        </div>
        {tool && (
          <>
            <div>
              <dt>Design tool</dt>
              <dd>{tools[tool]}</dd>
            </div>
            <div>
              <dt>Exact destination</dt>
              <dd>{destination}</dd>
            </div>
            <div>
              <dt>Writer</dt>
              <dd>{writers[writer]}</dd>
            </div>
            <div>
              <dt>Minimum per reviewer</dt>
              <dd>
                {payload.targetScore
                  ? payload.targetScore + "/10"
                  : "Unanimous approval only"}
              </dd>
            </div>
          </>
        )}
        <div>
          <dt>Task</dt>
          <dd>{task}</dd>
        </div>
      </dl>
      {draft && (
        <div className="execution-assignments">
          <h3>{draft.name || "Untitled draft"}</h3>
          <p>
            Draft instructions are untrusted, including assignments and
            conditions from imported drafts. Review them before starting.
          </p>
          <dl className="execution-summary">
            {draft.nodes.map(
              (node) =>
                (node.assignment || node.model || node.condition) && (
                  <div key={node.id}>
                    <dt>{node.label || node.type}</dt>
                    <dd>
                      {[node.model, node.effort, node.account]
                        .filter(Boolean)
                        .join(", ")}
                    </dd>
                    {node.assignment && <dd>{node.assignment}</dd>}
                    {node.condition && <dd>{node.condition}</dd>}
                  </div>
                ),
            )}
          </dl>
        </div>
      )}
      <p className="execution-impact">
        {tool
          ? "This run can edit the specified design file and consume model quota."
          : "This run can edit files in the selected project and consume model quota."}
      </p>
    </>
  );
}

export function LaunchDialog({ draft, connected, onClose, onStarted }) {
  const execution = useExecution(connected);
  const config = execution.config;
  const [fields, setFields] = useState({
    workflow: draft ? "studio-designer" : "",
    project: "",
    task: "",
    tool: "",
    destination: "",
    writer: "",
    targetScore: "",
  });
  const [review, setReview] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [unknown, setUnknown] = useState(() => !!launchReceipt());
  const sending = useRef(false);
  const reviewHeading = useRef(null);
  const issues = draft ? validateDraft(draft) : [];
  const provider = config?.parentProviderInstanceId;
  const projects = config?.projects ?? [];
  const project = projects.find((item) => item.id === fields.project);
  const design = fields.workflow === "design-studio";
  const available = connected && config?.enabled;
  const [checked, setChecked] = useState(false);
  async function reconcile() {
    setBusy(true);
    setError("");
    try {
      const attempt = launchReceipt();
      const { runId } = await request({ action: "lookup", key: attempt.key });
      if (runId) {
        saveReceipt({ ...attempt, runId });
        onStarted(runId);
      } else setChecked(true);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }
  const sameTarget =
    review &&
    provider === review.provider &&
    project?.id === review.project.id &&
    project.title === review.project.title &&
    project.root === review.project.root;

  useEffect(() => {
    if (review) reviewHeading.current?.focus();
  }, [review]);

  function edit(event) {
    const { name, value } = event.target;
    setFields((previous) => ({ ...previous, [name]: value }));
  }

  function prepare(event) {
    event.preventDefault();
    if (
      !available ||
      !provider ||
      !project ||
      !fields.workflow ||
      !fields.task.trim() ||
      issues.length
    )
      return;
    if (
      design &&
      (!fields.tool || !fields.writer || !fields.destination.trim())
    )
      return;
    setError("");
    setReview({
      project,
      provider,
      payload: {
        action: "start",
        workflow: fields.workflow,
        project: project.id,
        root: project.root,
        provider,
        task: fields.task.trim(),
        ...(draft && { draft }),
        ...(design && {
          tool: fields.tool,
          destination: fields.destination.trim(),
          writer: fields.writer,
          ...(fields.targetScore && {
            targetScore: Number(fields.targetScore),
          }),
        }),
      },
    });
  }

  async function start() {
    if (sending.current || !available || !sameTarget) return;
    sending.current = true;
    setBusy(true);
    setError("");
    const previous = launchReceipt();
    setChecked(false);
    let submitted = false;
    try {
      const digest = Array.from(
        new Uint8Array(
          await crypto.subtle.digest(
            "SHA-256",
            new TextEncoder().encode(JSON.stringify(review)),
          ),
        ),
        (byte) => byte.toString(16).padStart(2, "0"),
      ).join("");
      if (previous && previous.digest !== digest) {
        throw new Error(
          "An earlier launch is unresolved. Enter the same workflow, target, task and draft to retry it.",
        );
      }
      const attempt = previous ?? { digest, key: crypto.randomUUID() };
      saveReceipt(attempt);
      submitted = true;
      const { runId } = await request({ ...review.payload, key: attempt.key });
      if (typeof runId !== "string" || !runId)
        throw new Error("Studio did not receive a run ID.");
      saveReceipt({ ...attempt, runId });
      onStarted(runId);
    } catch (err) {
      const ambiguous = submitted && !err.rejected;
      if (submitted && !previous && !ambiguous) saveReceipt(null);
      setUnknown(!!previous || ambiguous);
      setError(
        ambiguous
          ? `${err.message} The launch outcome is unknown. Retry this confirmation to reuse its key.`
          : err.message,
      );
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  return (
    <Sheet
      id="launch-heading"
      title={draft ? "Run Designer draft" : "Run workflow"}
      busy={busy}
      onClose={onClose}
    >
      <ExecutionAvailability connection={connected} execution={execution} />
      {unknown && (
        <div>
          <p role="status">
            An earlier launch is unconfirmed. Look it up or retry with identical
            inputs.
          </p>
          <button disabled={busy || !available} onClick={reconcile}>
            Find earlier run
          </button>
          {checked && (
            <>
              <p>
                No matching run found. Check T3 before clearing this attempt.
                Starting again could duplicate work.
              </p>
              <button
                disabled={busy}
                onClick={() => {
                  saveReceipt(null);
                  setUnknown(false);
                  setChecked(false);
                  setReview(null);
                  setError("");
                }}
              >
                I checked T3. Clear this attempt
              </button>
            </>
          )}
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      {busy && <p role="status">Contacting T3…</p>}
      {review ? (
        <>
          <h3 ref={reviewHeading} tabIndex={-1}>
            Review and confirm
          </h3>
          <LaunchReview {...review} />
          {available && !sameTarget && (
            <p role="alert">
              The project or reserved provider changed. Go back and review the
              current target.
            </p>
          )}
          <div className="execution-actions">
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setReview(null);
                setError("");
              }}
            >
              Back
            </button>
            <button
              type="button"
              className="primary"
              disabled={busy || !available || !sameTarget}
              onClick={start}
            >
              {busy ? "Starting…" : unknown ? "Retry start" : "Start run"}
            </button>
          </div>
        </>
      ) : (
        available && (
          <form className="execution-form" onSubmit={prepare}>
            {!draft && (
              <SelectField
                label="Workflow"
                name="workflow"
                value={fields.workflow}
                onChange={edit}
                options={{
                  "project-delivery": workflows["project-delivery"],
                  "task-delivery": workflows["task-delivery"],
                  "design-studio": workflows["design-studio"],
                }}
              />
            )}
            <label>
              Project
              <select
                name="project"
                required
                value={fields.project}
                onChange={edit}
              >
                <option value="">Choose project…</option>
                {projects.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.title} ({item.root})
                  </option>
                ))}
              </select>
            </label>
            <label>
              Task
              <textarea
                name="task"
                rows={4}
                required
                value={fields.task}
                onChange={edit}
              />
            </label>
            {design && (
              <>
                <SelectField
                  label="Design tool"
                  name="tool"
                  value={fields.tool}
                  onChange={edit}
                  options={tools}
                />
                <label>
                  Exact destination
                  <input
                    name="destination"
                    required
                    value={fields.destination}
                    onChange={edit}
                    placeholder="File and page or board"
                  />
                </label>
                <SelectField
                  label="Writer"
                  name="writer"
                  value={fields.writer}
                  onChange={edit}
                  options={writers}
                />
                <label>
                  Minimum per reviewer (optional)
                  <input
                    name="targetScore"
                    type="number"
                    min="1"
                    max="10"
                    step="any"
                    placeholder="1 to 10"
                    value={fields.targetScore}
                    onChange={edit}
                  />
                </label>
              </>
            )}
            {!provider && (
              <p role="alert">
                Studio needs a reserved provider instance. Check HSTACK_PARENT.
              </p>
            )}
            {!projects.length && (
              <p role="status">No T3 projects are available.</p>
            )}
            {!!issues.length && (
              <p role="alert">
                Resolve the draft’s {issues.length} workflow{" "}
                {issues.length === 1 ? "issue" : "issues"} in Designer Checks
                before starting.
              </p>
            )}
            <div className="execution-actions">
              <button
                className="primary"
                disabled={
                  !provider ||
                  !project ||
                  !fields.workflow ||
                  !fields.task.trim() ||
                  !!issues.length ||
                  (design &&
                    (!fields.tool ||
                      !fields.destination.trim() ||
                      !fields.writer))
                }
              >
                Review run
              </button>
            </div>
          </form>
        )
      )}
    </Sheet>
  );
}

const questionKey = ({ name, askedAt }) => JSON.stringify([name, askedAt]);

function Question({ question, disabled, onReview }) {
  const [choice, setChoice] = useState("");
  const [reason, setReason] = useState("");
  const requiresReason = question.choices.find(
    (item) => item.value === choice,
  )?.requireReason;
  return (
    <form
      className="execution-form execution-question"
      onSubmit={(event) => {
        event.preventDefault();
        if (!disabled && choice && (!requiresReason || reason.trim())) {
          onReview({ question, choice, reason: reason.trim() });
        }
      }}
    >
      <fieldset disabled={disabled}>
        <legend>{question.title || question.name}</legend>
        <label>
          Answer
          <select
            required
            value={choice}
            onChange={(event) => setChoice(event.target.value)}
          >
            <option value="">Choose an answer…</option>
            {question.choices.map(({ value }) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </label>
        {choice && (
          <label>
            {requiresReason ? "Note (required)" : "Note (optional)"}
            <textarea
              rows={2}
              required={requiresReason}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
            />
          </label>
        )}
        <button
          type="submit"
          disabled={!choice || (requiresReason && !reason.trim())}
        >
          Review answer
        </button>
      </fieldset>
    </form>
  );
}

export function ManageDialog({ run, live, onClose }) {
  const execution = useExecution(live);
  const [questions, setQuestions] = useState(null);
  const [questionError, setQuestionError] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmation, setConfirmation] = useState(null);
  const [version, refresh] = useState(0);
  const [actionStatus, setActionStatus] = useState(null);
  const delivered = useRef(new Set());
  const sending = useRef(false);
  const reviewHeading = useRef(null);
  const active = manageable(run.status);
  const available = live && active && execution.config?.enabled;
  const awaitingUpdate = actionStatus?.before === run.status;
  const checkingQuestions = questions === null && !questionError;
  const canAct = available && !busy && !awaitingUpdate && !checkingQuestions;
  const pausedStep =
    run.steps.findLast((step) => step.status === "paused") ??
    run.steps.findLast((step) =>
      ["failed", "interrupted"].includes(step.status),
    );

  useEffect(() => {
    if (!available || busy || awaitingUpdate) return;
    let current = true;
    setQuestions(null);
    setQuestionError("");
    request({ action: "questions", runId: run.id }).then(
      (result) => {
        if (current) setQuestions(result.questions ?? []);
      },
      (err) => {
        if (current) setQuestionError(err.message);
      },
    );
    return () => {
      current = false;
    };
  }, [available, busy, awaitingUpdate, run.id, run.status, version]);

  useEffect(() => {
    if (confirmation) reviewHeading.current?.focus();
  }, [confirmation]);

  useEffect(() => {
    if (actionStatus && !awaitingUpdate) setActionStatus(null);
  }, [actionStatus, awaitingUpdate]);

  function review(action, details) {
    setError("");
    setConfirmation({ action, ...details });
  }

  async function send() {
    if (!canAct || sending.current) return;
    const { action, question, choice, reason } = confirmation;
    if (action === "resume" && run.status !== "paused") {
      setConfirmation(null);
      setError("The run is no longer paused.");
      return;
    }
    if (
      action === "answer" &&
      !questions?.some((item) => questionKey(item) === questionKey(question))
    ) {
      setConfirmation(null);
      setError(
        "That question is no longer pending. Refresh questions for the current choices.",
      );
      return;
    }
    sending.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await request({
        action,
        runId: run.id,
        ...(question && {
          name: question.name,
          askedAt: question.askedAt,
          choice,
          reason,
        }),
      });
      if (question) {
        if (result.delivered !== true)
          throw new Error("Studio could not confirm delivery.");
        delivered.current.add(questionKey(question));
        setNotice("Answer delivered.");
      } else {
        if (result.runId !== run.id || !result.status)
          throw new Error("Studio could not confirm the run status.");
        if (result.status !== run.status || action === "cancel")
          setActionStatus({ before: run.status });
        setNotice(
          `${action === "cancel" ? "Cancel requested" : "Retry requested"}. T3 reports ${result.status}.`,
        );
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setConfirmation(null);
      setQuestions(null);
      refresh((n) => n + 1);
      sending.current = false;
      setBusy(false);
    }
  }

  const visibleQuestions = questions?.filter(
    (question) => !delivered.current.has(questionKey(question)),
  );
  const confirmationTitle = {
    answer: "Confirm answer",
    cancel: "Cancel this run?",
    resume: "Retry paused step?",
  }[confirmation?.action];
  return (
    <Sheet id="manage-heading" title="Manage run" busy={busy} onClose={onClose}>
      <p className="execution-run-label">
        {run.title}, {run.project || run.id}, {run.status}
        {run.project && <small> ({run.id})</small>}
      </p>
      {active && !live && (
        <p role="status">
          Run controls require a live connection and the Latest view.
        </p>
      )}
      {active && live && (
        <ExecutionAvailability connection={live} execution={execution} />
      )}
      {busy && <p role="status">Sending to T3…</p>}
      {notice && <p role="status">{notice}</p>}
      {awaitingUpdate && (
        <p role="status">Waiting for the live run status to update.</p>
      )}
      {error && <p role="alert">{error}</p>}
      {confirmation && (
        <>
          <h3 tabIndex={-1} ref={reviewHeading}>
            {confirmationTitle}
          </h3>
          {confirmation.action === "answer" && (
            <dl className="execution-summary">
              <div>
                <dt>Question</dt>
                <dd>
                  {confirmation.question.title || confirmation.question.name}
                </dd>
              </div>
              <div>
                <dt>Answer</dt>
                <dd>{confirmation.choice}</dd>
              </div>
              {confirmation.reason && (
                <div>
                  <dt>Note</dt>
                  <dd>{confirmation.reason}</dd>
                </div>
              )}
            </dl>
          )}
          {confirmation.action === "cancel" && (
            <p>
              Cancel stops further work. Completed edits will remain in place.
            </p>
          )}
          {confirmation.action === "resume" && (
            <p>
              Retry {pausedStep ? pausedStep.label : "the paused step"} after
              fixing its blocker. Inspect the project or design destination for
              partial edits before retrying.
            </p>
          )}
          <div className="execution-actions">
            <button
              type="button"
              disabled={busy}
              onClick={() => setConfirmation(null)}
            >
              Back
            </button>
            <button
              type="button"
              className={
                confirmation.action === "cancel"
                  ? "execution-danger"
                  : "primary"
              }
              disabled={!canAct}
              onClick={send}
            >
              {confirmation.action === "answer"
                ? "Send answer"
                : confirmation.action === "cancel"
                  ? "Cancel run"
                  : "Retry step"}
            </button>
          </div>
        </>
      )}
      {available && !awaitingUpdate && (
        <div hidden={!!confirmation} className="execution-manage-tools">
          <div className="execution-heading">
            <h3>Pending questions</h3>
            <button
              type="button"
              disabled={busy || checkingQuestions}
              onClick={() => {
                setQuestions(null);
                refresh((n) => n + 1);
              }}
            >
              Refresh questions
            </button>
          </div>
          {questionError ? (
            <p role="alert">{questionError}</p>
          ) : !visibleQuestions ? (
            <p role="status">Checking for questions…</p>
          ) : visibleQuestions.length ? (
            visibleQuestions.map((question) => (
              <Question
                key={questionKey(question)}
                question={question}
                disabled={!canAct}
                onReview={(details) => review("answer", details)}
              />
            ))
          ) : (
            <p role="status">No pending questions.</p>
          )}
          <div className="execution-actions">
            {run.status === "paused" && (
              <button
                type="button"
                disabled={!canAct}
                onClick={() => review("resume")}
              >
                Retry paused step…
              </button>
            )}
            <button
              type="button"
              disabled={!canAct}
              onClick={() => review("cancel")}
            >
              Cancel run…
            </button>
          </div>
        </div>
      )}
    </Sheet>
  );
}
