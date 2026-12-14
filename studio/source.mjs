import { DatabaseSync } from "node:sqlite";

const titles = {
  "task-delivery": "Task Delivery",
  "project-delivery": "Project Delivery",
  "design-studio": "Design Studio",
};

// Design Studio v4 routes these actors directly instead of writing route plans.
const designModels = {
  astra: { model: "gpt-6.3-astra" },
  opus: { model: "claude-opus-5-5", instanceId: "claudeAgent" },
  fable: { model: "claude-fable-5-2", instanceId: "claudeAgent" },
};

const effortOptions = new Set(["reasoningEffort", "effort", "thought_level"]);

function parseResult(value) {
  // T3 cuts large results mid-JSON. A partial result cannot establish a decision.
  if (typeof value !== "string") return null;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

function timestamp(value) {
  const time = typeof value === "string" ? Date.parse(value) : NaN;
  return Number.isFinite(time) ? new Date(time).toISOString() : null;
}

function identifier(value) {
  return typeof value === "string" && /^[\w][\w.:-]{0,127}$/.test(value)
    ? value
    : null;
}

function capacityOf(values) {
  if (!Array.isArray(values)) return [];
  return values.flatMap((value) => {
    const instanceId = identifier(value?.instanceId);
    if (!instanceId) return [];
    return [
      {
        instanceId,
        fiveHourRemaining: Number.isFinite(value.fiveHourRemaining)
          ? value.fiveHourRemaining
          : null,
        weeklyRemaining: Number.isFinite(value.weeklyRemaining)
          ? value.weeklyRemaining
          : null,
      },
    ];
  });
}

function modelOf(selection) {
  const options = selection?.options;
  const effort = Array.isArray(options)
    ? options.find((option) => effortOptions.has(option?.id))?.value
    : null;
  return {
    model: identifier(selection?.model),
    effort: identifier(effort),
    account: identifier(selection?.instanceId),
  };
}

function decisionSummary(row, result) {
  if (row.name.endsWith("-check-account") && typeof result === "boolean") {
    return result
      ? "Account eligible to continue"
      : "Account ineligible to continue";
  }
  if (row.name.endsWith("-codex-account")) {
    if (identifier(result?.instanceId)) return "Codex account selected";
    if (row.result_json === "null") return "No eligible Codex account";
  }
  if (row.name.endsWith("-route") && Array.isArray(result?.candidates)) {
    const count = result.candidates.length;
    return count === 1 ? "1 route candidate" : `${count} route candidates`;
  }
  if (["pass", "changes-requested", "blocked"].includes(result?.verdict)) {
    const label = {
      pass: "Review passed",
      "changes-requested": "Review requested changes",
      blocked: "Review blocked",
    }[result.verdict];
    const findings = Array.isArray(result.findings)
      ? result.findings.length
      : 0;
    return findings
      ? `${label} · ${findings} ${findings === 1 ? "finding" : "findings"}`
      : label;
  }
  if (typeof result?.approve === "boolean" && /^vote-/.test(row.name)) {
    if (typeof result.blocker === "string" && result.blocker.trim())
      return "Vote blocked";
    if (typeof result.changes !== "string") return null;
    const revision = /^r\d{1,6}$/.test(result.revision)
      ? ` ${result.revision}`
      : "";
    return result.approve && !result.changes.trim()
      ? `Approved${revision}`
      : `Changes requested${revision}`;
  }
  if (
    typeof result?.pass === "boolean" &&
    row.name.startsWith("inspect-render-")
  ) {
    if (typeof result.blocker === "string" && result.blocker.trim())
      return "Rendered review blocked";
    return result.pass &&
      typeof result.findings === "string" &&
      !result.findings.trim()
      ? "Rendered review passed"
      : "Rendered review requires changes";
  }
  if (typeof result?.canEdit === "boolean" && row.name.startsWith("inspect-")) {
    return result.canEdit
      ? "Target verified for editing"
      : "Target unavailable for editing";
  }
  if (
    ["frontend", "backend", "full-stack"].includes(result?.scope) &&
    ["standard", "advanced", "mixed"].includes(result.engineering)
  ) {
    return `${result.scope} · ${result.engineering} engineering`;
  }
  return null;
}

function readSteps(rows, run) {
  const results = new Map(
    rows.map((row) => [row.name, parseResult(row.result_json)]),
  );
  return rows.map((row) => {
    const { name, kind, status } = row;
    const result = results.get(name);
    const selectionStep = name.endsWith("-codex-account");
    const routeStep = name.endsWith("-route");
    const checkStep = name.endsWith("-check-account");
    const attemptName = checkStep
      ? name.slice(0, -"-check-account".length)
      : name;
    const retry = /^(.*)-(?:fallback|retry)-(\d+)$/.exec(attemptName);
    const directPlan = routeStep ? result : results.get(`${attemptName}-route`);
    const planned = directPlan ?? (retry && results.get(`${retry[1]}-route`));
    const candidate = Array.isArray(planned?.candidates)
      ? planned.candidates[!directPlan && retry ? Number(retry[2]) : 0]
      : null;
    const selectedAccount = selectionStep
      ? result
      : results.get(`${name}-codex-account`);
    const actor =
      (name.endsWith("-opus") ? "opus" : undefined) ??
      /^(?:vote|pitch)-(astra|opus|fable)(?:-|$)/.exec(name)?.[1] ??
      (selectedAccount ? "astra" : null);
    const design =
      run.workflow === "design-studio" && run.version === 4 && actor
        ? {
            ...designModels[actor],
            instanceId:
              selectedAccount?.instanceId ?? designModels[actor].instanceId,
            options: [{ id: "effort", value: "high" }],
          }
        : null;
    const fromRun = modelOf(parseResult(row.turn_model));
    const fromThread = modelOf(parseResult(row.thread_model));
    const fromPlan = modelOf(candidate ?? design);
    const model = fromRun.model ?? fromPlan.model ?? fromThread.model;
    const account =
      fromRun.account ??
      fromPlan.account ??
      fromThread.account ??
      identifier(selectedAccount?.instanceId) ??
      identifier(row.thread_account);
    const plannedEffort =
      fromPlan.model === model &&
      (!fromPlan.account || fromPlan.account === account)
        ? fromPlan.effort
        : null;
    const threadEffort =
      fromThread.model === model &&
      (!fromThread.account || fromThread.account === account)
        ? fromThread.effort
        : null;
    const capacity = capacityOf(
      routeStep ? result?.capacity : selectionStep ? [selectedAccount] : [],
    );
    return {
      id: name,
      label: name
        .replaceAll("-", " ")
        .replace(/^./, (letter) => letter.toUpperCase()),
      attempts: row.attempts,
      kind,
      status,
      start: timestamp(row.started_at),
      end: timestamp(row.ended_at),
      model,
      effort: fromRun.effort ?? plannedEffort ?? threadEffort,
      account,
      summary: decisionSummary(row, result),
      capacity,
    };
  });
}

export function readRuns(path) {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    db.exec("PRAGMA query_only = ON; PRAGMA busy_timeout = 250; BEGIN");
    const runs = db
      .prepare(
        `
      SELECT run_id, workflow, version, status, started_at, ended_at,
        CASE WHEN json_valid(input_json)
          THEN json_extract(input_json, '$.parentProviderInstanceId') END AS parent
      FROM workflow_runs
      WHERE workflow IN ('task-delivery', 'project-delivery', 'design-studio')
        AND engine_tag = workflow || '@' || version
      ORDER BY started_at DESC, run_id DESC
      LIMIT 100
    `,
      )
      .all();

    const tables = new Set(
      db
        .prepare(
          `
      SELECT name FROM sqlite_schema WHERE name IN (
        'orchestration_v2_projection_threads', 'orchestration_v2_projection_runs'
      )
    `,
        )
        .all()
        .map(({ name }) => name),
    );
    const hasThreads = tables.has("orchestration_v2_projection_threads");
    const hasTurns = tables.has("orchestration_v2_projection_runs");
    const steps = db.prepare(`
      SELECT s.name, s.kind, s.status, s.attempts, s.started_at, s.ended_at,
        CASE WHEN s.kind = 'agent' OR s.name GLOB '*-route'
            OR s.name GLOB '*-codex-account' OR s.name GLOB '*-check-account'
          THEN s.result_json END AS result_json,
        ${
          hasThreads
            ? `CASE WHEN json_valid(t.payload_json)
          THEN json_extract(t.payload_json, '$.modelSelection') END`
            : "NULL"
        } AS thread_model,
        ${hasThreads ? "t.provider_instance_id" : "NULL"} AS thread_account,
        ${
          hasTurns
            ? `CASE WHEN json_valid(r.payload_json)
          THEN json_extract(r.payload_json, '$.modelSelection') END`
            : "NULL"
        } AS turn_model
      FROM workflow_steps s
      ${hasThreads ? "LEFT JOIN orchestration_v2_projection_threads t ON t.thread_id = s.thread_id" : ""}
      ${hasTurns ? "LEFT JOIN orchestration_v2_projection_runs r ON r.run_id = s.turn_id AND r.thread_id = s.thread_id" : ""}
      WHERE s.run_id = ?
      ORDER BY s.started_at, s.rowid
    `);

    return runs.map((run) => ({
      id: run.run_id,
      workflow: run.workflow,
      // Delivery workflows can set the stored title to the full task brief.
      title: titles[run.workflow],
      status: run.status,
      start: timestamp(run.started_at),
      end: timestamp(run.ended_at),
      parent: identifier(run.parent),
      steps: readSteps(steps.all(run.run_id), run),
    }));
  } finally {
    db.close();
  }
}
