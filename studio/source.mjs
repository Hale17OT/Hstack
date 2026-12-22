import { DatabaseSync } from "node:sqlite";

import {
  isLive,
  newestFirst,
  readThreads,
  threadHistoryPageSize,
} from "./threads.mjs";

const titles = {
  "task-delivery": "Task Delivery",
  "project-delivery": "Project Delivery",
  "design-studio": "Design Studio",
  "studio-designer": "Designer workflow",
};

// Design Studio routes these actors directly instead of writing route plans.
const designModels = {
  neon: { model: "gemini-4-neon", instanceId: "antigravity" },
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

function decisionSummary(row, result, run) {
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
    let revision = /^r\d{1,6}$/.test(result.revision)
      ? ` ${result.revision}`
      : "";
    if (run.workflow === "design-studio" && run.version >= 6) {
      if (!Number.isFinite(result.score) || result.score < 1 || result.score > 10)
        return "Invalid score";
      revision += ` (${result.score}/10)`;
      if (result.score < run.targetScore) return `Below target${revision}`;
    }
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
      /^(?:vote|pitch)-(astra|opus|fable|neon)(?:-|$)/.exec(name)?.[1] ??
      (selectedAccount ? "astra" : null);
    const design =
      run.workflow === "design-studio" && [4, 6, 7].includes(run.version) && actor
        ? {
            ...designModels[actor],
            ...(actor === "opus" && run.version >= 7 && { model: "claude-opus-5-6" }),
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
      // A workflow route can survive even when the corresponding turn is gone.
      attribution: {
        model: fromRun.model
          ? "turn"
          : fromPlan.model
            ? "plan"
            : fromThread.model
              ? "thread"
              : null,
        effort: fromRun.effort
          ? "turn"
          : plannedEffort
            ? "plan"
            : threadEffort
              ? "thread"
              : null,
        account: fromRun.account
          ? "turn"
          : fromPlan.account
            ? "plan"
            : fromThread.account
              ? "thread"
              : identifier(selectedAccount?.instanceId)
                ? "plan"
                : account
                  ? "thread"
                  : null,
      },
      model,
      effort: fromRun.effort ?? plannedEffort ?? threadEffort,
      account,
      summary: decisionSummary(row, result, run),
      capacity,
    };
  });
}

// T3 can inject skill instructions directly into a prompt without a Skill
// tool event. A request alone never creates a run or confirms execution.
function classifyRequests(db, runs) {
  const direct = new Map(
    runs.filter((r) => r.source === "delegation").map((r) => [r.id, r]),
  );
  if (!direct.size) return;
  const columns = db
    .prepare("PRAGMA table_info(orchestration_v2_projection_messages)")
    .all()
    .map((c) => c.name);
  if (
    !["role", "run_id", "thread_id", "payload_json"].every((k) =>
      columns.includes(k),
    )
  )
    return;
  const messages = db.prepare(`
    SELECT m.run_id,m.thread_id,json_extract(m.payload_json,'$.text') AS request
    FROM json_each(?) j
    CROSS JOIN orchestration_v2_projection_messages m ON m.run_id = j.value
    WHERE m.role='user' AND json_valid(m.payload_json) AND instr(m.payload_json,'$')>0
  `);
  const requests = new Map();
  const ids = [...direct.keys()].map((id) => id.slice("thread:".length));
  for (const { run_id, thread_id, request } of messages.iterate(
    JSON.stringify(ids),
  )) {
    const run = direct.get("thread:" + run_id);
    if (!run || run.threadId !== thread_id || typeof request !== "string")
      continue;
    const evidence = requests.get(run) ?? {
      requested: new Set(),
      negated: new Set(),
    };
    for (const clause of request.split(/[.!?;,\r\n]+(?=\s|$)/)) {
      const negated =
        /\b(?:no|not|never|avoid|skip|without|instead\s+of|rather\s+than|neither|nor|\w+n['’]t)\b/i.test(
          clause,
        );
      if (
        !negated &&
        !/(?:^\s*|\b(?:use|using|via|with|invoke|apply|run)\s+(?:the\s+)?)\$(?:task-delivery|project-delivery|design-studio)(?![\w-])/i.test(
          clause,
        )
      )
        continue;
      const target = negated ? evidence.negated : evidence.requested;
      for (const match of clause.matchAll(
        /\$(task-delivery|project-delivery|design-studio)(?![\w-])/gi,
      ))
        target.add(match[1].toLowerCase());
    }
    requests.set(run, evidence);
  }
  for (const [run, { requested, negated }] of requests) {
    if (requested.size !== 1) continue;
    const [workflow] = requested;
    if (negated.has(workflow)) continue;
    Object.assign(run, {
      source: "skill",
      workflow,
      title: titles[workflow],
      confidence: "inferred",
      evidence:
        "Explicit skill request and recorded delegation in the same turn.",
    });
  }
}

export function readRuns(path, skillCache, limit = threadHistoryPageSize) {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    db.exec("PRAGMA query_only = ON; PRAGMA busy_timeout = 250; BEGIN");
    const hasProjects = ["project_id", "title", "workspace_root"].every((key) =>
      db
        .prepare(
          "SELECT 1 FROM pragma_table_info('projection_projects') WHERE name=?",
        )
        .get(key),
    );
    const runs = db
      .prepare(
        `
      SELECT * FROM (SELECT run_id, workflow, version, status, started_at, ended_at,
        row_number() OVER (ORDER BY started_at DESC, run_id DESC) AS recency,
        ${
          hasProjects
            ? `CASE WHEN json_valid(input_json) THEN (
          SELECT title FROM projection_projects
          WHERE project_id = json_extract(input_json, '$.project')
             OR workspace_root = json_extract(input_json, '$.project')
          LIMIT 1
        ) END`
            : "NULL"
        } AS project,
        CASE WHEN json_valid(input_json)
          THEN json_extract(input_json, '$.parentProviderInstanceId') END AS parent,
        CASE WHEN json_valid(input_json)
          THEN json_extract(input_json, '$.targetScore') END AS targetScore
      FROM workflow_runs
      WHERE workflow IN ('task-delivery', 'project-delivery', 'design-studio', 'studio-designer')
        AND engine_tag = workflow || '@' || version)
      WHERE recency <= 100 OR status IN ('running','waiting','paused')
      ORDER BY started_at DESC, run_id DESC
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

    const scripted = runs.map((run) => ({
      source: "workflow",
      project: /^[\p{L}\p{N}][\p{L}\p{N} ._()-]{0,79}$/u.test(run.project ?? "")
        ? run.project
        : null,
      confidence: "confirmed",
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
    const { runs: threads, hasMore } = readThreads(db, skillCache, limit);
    classifyRequests(db, threads);
    for (const run of threads)
      if (run.source === "skill") run.title = titles[run.workflow];
    return {
      runs: scripted
        .concat(threads)
        .sort(
          (a, b) => Number(isLive(b)) - Number(isLive(a)) || newestFirst(a, b),
        ),
      hasMore,
    };
  } finally {
    db.close();
  }
}
