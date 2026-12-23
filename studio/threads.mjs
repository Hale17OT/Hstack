const prefix = "orchestration_v2_projection_";
const tables = {
  runs: prefix + "runs",
  threads: prefix + "threads",
  messages: prefix + "messages",
  items: prefix + "turn_items",
  subagents: prefix + "subagents",
  providerTurns: prefix + "provider_turns",
  projects: "projection_projects",
  workflowSteps: "workflow_steps",
  requests: prefix + "runtime_requests",
};

const liveStates = [
  "queued",
  "preparing",
  "starting",
  "running",
  "waiting",
  "pending",
];
const statuses = new Set([
  ...liveStates,
  "completed",
  "failed",
  "interrupted",
  "cancelled",
  "rolled_back",
]);
export const threadHistoryPageSize = 100;
export function isLive(run) {
  return liveStates.includes(run.status);
}

export function newestFirst(a, b) {
  return (
    (Date.parse(b.latestStart ?? b.start) || 0) -
    (Date.parse(a.latestStart ?? a.start) || 0)
  );
}
const efforts = new Set(["reasoningEffort", "effort", "thought_level"]);
export const workflowTitles = {
  "task-delivery": "Task Delivery",
  "project-delivery": "Project Delivery",
  "design-studio": "Design Studio",
  "creative-studio": "Creative Studio",
  "pr-delivery": "PR Delivery",
  "commit-catchup": "Commit Catchup",
};
// A delivery can finish by using one of these. They never outrank the main skill.
export const helperWorkflows = new Set(["pr-delivery", "commit-catchup"]);

function identifier(value) {
  return typeof value === "string" && /^[\w][\w.:-]{0,127}$/.test(value)
    ? value
    : null;
}

function projectionId(value) {
  return typeof value === "string" && /^[\w][\w.%:-]{0,511}$/.test(value)
    ? value
    : null;
}

function modelId(value) {
  return typeof value === "string" &&
    value.length <= 128 &&
    /^[\w][\w.:-]*(?:\/[\w][\w.:-]*)?$/.test(value)
    ? value
    : null;
}

function timestamp(value) {
  const time = typeof value === "string" ? Date.parse(value) : NaN;
  return Number.isFinite(time) ? new Date(time).toISOString() : null;
}

// Titles are what T3 already shows for a thread or delegation. Keep them to one
// bounded line. Prompts and replies are never read for display.
export function titleText(value) {
  if (typeof value !== "string") return null;
  const text = value.replace(/[\s\p{Cc}\p{Cf}]+/gu, " ").trim();
  return text ? [...text].slice(0, 160).join("") : null;
}

// Codex names its own subagents with a path such as /root/client_review.
function agentTitle(value) {
  const title = titleText(value);
  const path = /^\/root(?:\/\w+)*\/(\w+)$/.exec(title ?? "");
  return path
    ? path[1].replaceAll("_", " ").replace(/^./, (c) => c.toUpperCase())
    : title;
}

// Provider messages can name accounts, paths and prompts. Only these fixed
// reasons leave the server.
const failureReasons = [
  ["Usage limit reached", /usage limit|rate limit|quota/i],
  ["Account needs verification", /verify your|VALIDATION_REQUIRED/i],
  [
    "Signed out",
    /refresh token|sign in again|could not authenticate|auth login|unauthorized/i,
  ],
  ["Model at capacity", /at capacity|overloaded/i],
  ["Conversation open in another client", /open in another/i],
  ["Model not accepted by the provider", /did not accept the model/i],
  ["Blocked by a provider safety check", /flagged for/i],
  ["Codex home could not be prepared", /shadow home/i],
  ["Request timed out", /timed out|timeout/i],
];
const failureClasses = {
  usage_limit: "Usage limit reached",
  permission_error: "Permission refused by the provider",
  transport_error: "Connection to the provider was lost",
  provider_error: "Provider error",
};
export function failureReason(kind, message, code) {
  if (kind === "usage_limit") return failureClasses.usage_limit;
  const text = [message, code].filter((v) => typeof v === "string").join(" ");
  return (
    failureReasons.find(([, pattern]) => pattern.test(text))?.[0] ??
    (Object.hasOwn(failureClasses, kind ?? "") ? failureClasses[kind] : null)
  );
}

function field(alias, path) {
  return `CASE WHEN json_valid(${alias}.payload_json)
    THEN json_extract(${alias}.payload_json, '$.${path}') END`;
}

function schema(db) {
  const present = new Set(
    db
      .prepare("SELECT name FROM sqlite_schema WHERE type = 'table'")
      .all()
      .map(({ name }) => name),
  );
  return Object.fromEntries(
    Object.entries(tables).map(([key, table]) => [
      key,
      new Set(
        present.has(table)
          ? db
              .prepare(`PRAGMA table_info(${table})`)
              .all()
              .map(({ name }) => name)
          : [],
      ),
    ]),
  );
}

function has(columns, ...names) {
  return names.every((name) => columns.has(name));
}

function notScripted(columns, thread, run) {
  if (!columns.has("thread_id")) return "1";
  const turn = columns.has("turn_id")
    ? `AND (w.turn_id IS NULL OR w.turn_id = ${run})`
    : "";
  return `NOT EXISTS (
    SELECT 1 FROM ${tables.workflowSteps} w WHERE w.thread_id = ${thread} ${turn}
  )`;
}

function skillSlug(value) {
  return typeof value === "string" && /^[a-z0-9][a-z0-9-]{0,63}$/.test(value)
    ? value
    : null;
}

function readSkillPath(value) {
  if (typeof value !== "string") return null;
  const match = /(?:^|[/\\])skills[/\\]([^/\\]+)[/\\]SKILL\.md$/i.exec(value);
  return skillSlug(match?.[1]?.toLowerCase());
}

// Match only literal encodings and switches outside the quoted paths.
const encoding = String.raw`(?:[a-z][\w-]*|\d+)`;
const readOption = String.raw`(?:-Raw|-Encoding\s+(?:${encoding}|'${encoding}'|"${encoding}"))`;
const powerShellContent = new RegExp(
  String.raw`^\s*Get-Content(?:\s+(?:-LiteralPath|-Path|${readOption}))*\s+(.+?)(?:\s+${readOption})*\s*$`,
  "i",
);

function shellSkills(command) {
  if (typeof command !== "string" || /[\r\n]/.test(command)) return [];
  const wrapper =
    /^\s*(?:"[^"\r\n]*[/\\](?:powershell|pwsh)(?:\.exe)?"|(?:powershell|pwsh)(?:\.exe)?)\s+-Command\s+(["'])([\s\S]*)\1\s*$/i.exec(
      command,
    );
  const text = wrapper?.[2] ?? command;
  const powerShellRead = powerShellContent.exec(text);
  const simpleRead = /^\s*(cat|type)(?:\s+--)?\s+(.+?)\s*$/i.exec(text);
  // Restrict sed to a single print command with numeric addresses.
  const sedRead =
    /^\s*sed\s+-n\s+(?:'\d+,\$p'|(['"]?)(?:\d+(?:,\d+)?)?p\1)(?:\s+--)?\s+(.+?)\s*$/.exec(
      text,
    );
  const args = powerShellRead?.[1] ?? simpleRead?.[2] ?? sedRead?.[2];
  if (!args) return [];

  // Only direct reads with literal arguments qualify. PowerShell also
  // permits a comma-separated list and the usual home path variables.
  const paths = [];
  const argument =
    /\s*(?:"([^"`\r\n]+)"|'([^'\r\n]+)'|([^\s"'&|;,<>\x60]+))\s*(,|$)/gy;
  while (argument.lastIndex < args.length) {
    const match = argument.exec(args);
    if (
      !match ||
      (match[4] && (!powerShellRead || argument.lastIndex === args.length))
    )
      return [];
    let path = match[1] ?? match[2] ?? match[3];
    if (powerShellRead && !match[2]) {
      path = path.replace(/^\$(?:env:USERPROFILE|HOME)(?=[/\\])/i, "");
    }
    if (
      /[$*?\x60]/.test(path) ||
      /^[+-]/.test(path) ||
      (!match[1] && !match[2] && /[(){}]/.test(path)) ||
      (!match[2] &&
        (sedRead || simpleRead?.[1].toLowerCase() === "cat") &&
        path.includes("\\"))
    )
      return [];
    const slug = readSkillPath(path);
    if (slug) paths.push(slug);
  }
  return paths;
}

function skillReader(db, columns, cache) {
  if (
    !has(
      columns,
      "run_id",
      "thread_id",
      "ordinal",
      "type",
      "status",
      "payload_json",
    )
  )
    return () => new Map();
  const tool = field("i", "toolName");
  const input = field("i", "input");
  const file = `coalesce(${field("i", "input.file_path")}, ${field("i", "input.path")})`;
  const eligible = `i.status = 'completed' AND i.type IN ('command_execution','dynamic_tool')`;
  const byRun = `i.run_id = c.run_id AND i.thread_id = c.thread_id`;
  const candidates = `
    WITH candidates AS (
      SELECT r.run_id, r.thread_id FROM json_each(?) j CROSS JOIN ${tables.runs} r ON r.run_id=j.value
    )`;
  // Compare evidence revisions even after the parent has finished. Items can
  // arrive or finish later without changing the parent's completion time.
  const revisions =
    columns.has("updated_at") &&
    db.prepare(`
    ${candidates}
    SELECT c.run_id, count(i.run_id) AS count, max(i.updated_at) AS updated_at
    FROM candidates c
    LEFT JOIN ${tables.items} i ON ${byRun} AND ${eligible}
    GROUP BY c.run_id
  `);
  const evidence = db.prepare(`
    ${candidates}
    SELECT i.run_id, i.type, ${tool} AS tool,
      CASE
        WHEN i.type = 'command_execution' THEN substr(${input}, 1, 1025)
        WHEN ${tool} = 'Skill' THEN ${field("i", "input.skill")}
        WHEN ${tool} = 'skill' THEN coalesce(${field("i", "input.skill")}, ${field("i", "input.name")})
        WHEN ${tool} IN ('Read', 'read', 'read_file') AND ${file} LIKE '%SKILL.md'
          THEN substr(${file}, 1, 1025)
      END AS candidate
    FROM candidates c
    CROSS JOIN ${tables.items} i ON ${byRun}
    WHERE ${eligible}
      AND (i.type = 'dynamic_tool' OR i.payload_json LIKE '%skill.md%')
      AND (
      (i.type = 'command_execution' AND ${field("i", "exitCode")} = 0
        AND ${input} LIKE '%SKILL.md%')
      OR (i.type = 'dynamic_tool' AND ${tool} IN ('Skill', 'skill', 'Read', 'read', 'read_file'))
    )
    ORDER BY i.run_id, i.ordinal
  `);
  return (turns) => {
    const skills = new Map();
    const pending = [];
    const finalized = revisions
      ? turns.filter(
          ({ completed_at, status }) => completed_at && !isLive({ status }),
        )
      : [];
    const revisionById = new Map(
      finalized.length
        ? revisions
            .all(JSON.stringify(finalized.map(({ run_id }) => run_id)))
            .map(({ run_id, count, updated_at }) => [
              run_id,
              `${count}:${updated_at}`,
            ])
        : [],
    );
    for (const turn of turns) {
      const entry = cache.get(turn.run_id);
      const revision = revisionById.get(turn.run_id);
      if (
        revision !== undefined &&
        entry?.revision === revision &&
        entry.end === turn.completed_at &&
        entry.thread === turn.thread_id
      ) {
        if (entry.skill) skills.set(turn.run_id, entry.skill);
      } else pending.push(turn.run_id);
    }
    const rows = pending.length ? evidence.all(JSON.stringify(pending)) : [];
    for (const { run_id, type, tool, candidate } of rows) {
      if (typeof candidate !== "string" || candidate.length > 1024) continue;
      const confirmed = tool === "Skill" || tool === "skill";
      const slugs = confirmed
        ? [skillSlug(candidate)]
        : type === "command_execution"
          ? shellSkills(candidate)
          : [readSkillPath(candidate)];
      for (const slug of slugs.filter(Boolean)) {
        if (!Object.hasOwn(workflowTitles, slug)) continue;
        const rank = Number(confirmed) * 2 + Number(!helperWorkflows.has(slug));
        const prior = skills.get(run_id);
        if (prior?.rank === rank && prior.workflow !== slug) {
          skills.set(run_id, { rank, ambiguous: true });
          continue;
        }
        if ((prior?.rank ?? -1) >= rank) continue;
        skills.set(run_id, {
          workflow: slug,
          confidence: confirmed ? "confirmed" : "inferred",
          evidence: confirmed
            ? "Completed skill invocation recorded by T3"
            : "Successful read of the skill instructions",
          rank,
        });
      }
    }
    for (const [id, match] of skills) if (match.ambiguous) skills.delete(id);
    for (const turn of finalized)
      cache.set(turn.run_id, {
        end: turn.completed_at,
        thread: turn.thread_id,
        revision: revisionById.get(turn.run_id),
        skill: skills.get(turn.run_id),
      });
    return skills;
  };
}

function providerModel(columns, run) {
  if (!has(columns, "run_attempt_id", "ordinal", "payload_json")) return "NULL";
  return `(
    SELECT ${field("p", "model")} FROM ${tables.providerTurns} p
    WHERE p.run_attempt_id = ${field(run, "activeAttemptId")}
    ORDER BY p.ordinal DESC LIMIT 1
  )`;
}

function accountOf(columns, alias) {
  return columns.has("provider_instance_id")
    ? `coalesce(${alias}.provider_instance_id, ${field(alias, "modelSelection.instanceId")})`
    : field(alias, "modelSelection.instanceId");
}

function selection(columns, alias) {
  return `${field(alias, "modelSelection.model")} AS model,
    ${field(alias, "modelSelection.options")} AS options,
    ${accountOf(columns, alias)} AS account`;
}

// Roles and focus areas are a fixed vocabulary, so labels stay safe to export.
const actions = [
  ["Recheck", /\bre[- ]?(?:check|review|verify|test)\b/i],
  [
    "Review",
    /\b(?:review(?:er|ing)?|votes?|audit|critique|critic|inspect|assessment)\b/i,
  ],
  [
    "Fix",
    /\b(?:fix(?:es|ing)?|repair|correct|resolve|patch|revise|reconcile)\b/i,
  ],
  [
    "Implementation",
    /\b(?:implement(?:ation|ing)?|(?:re)?build|wire|integrate|add|create|update|refactor|connect|generate|generator|illustrator|speed up)\b|^(?:model|sculpt|craft|forge|rig)\b/i,
  ],
  [
    "Testing",
    /\b(?:qa|tests?|testing|verify|verification|validate|validation|regression|check|confirm|exercise)\b/i,
  ],
  ["Planning", /\b(?:plan|planning|architecture|roadmap|synthesize|triage)\b/i],
  ["Design", /\b(?:design|redesign|concept|spec|mockup|wireframe)\b/i],
  [
    "Research",
    /\b(?:research|explore|investigate|analy[sz]e|analysis|trace|diagnose|discovery|read|compare|comparison|map|find)\b/i,
  ],
];
const areas = [
  ["Graph", /\b(?:graph|graphs|diagram)\b/i],
  ["Replay", /\breplay\b/i],
  ["History", /\bhistory\b/i],
  [
    "UI",
    /\b(?:ui|ux|front[- ]?end|layout|visual|screen|css|component[s]?|interface|responsive|canvas|figma|penpot)\b/i,
  ],
  ["API", /\b(?:apis?|endpoints?|graphql)\b/i],
  ["Backend", /\b(?:back[- ]?end|server|runtime)\b/i],
  ["Database", /\b(?:db|database|sqlite|sql|schema|migrations?)\b/i],
  ["Mobile", /\b(?:mobile|ios|android)\b/i],
  ["Accessibility", /\b(?:accessibility|a11y|keyboard|wcag)\b/i],
  ["Security", /\b(?:security|permissions|auth|authentication)\b/i],
  ["Performance", /\b(?:performance|latency|profiling)\b/i],
  ["Docs", /\b(?:docs|documentation|readme)\b/i],
  ["Workflow", /\b(?:workflows?|orchestration|routing)\b/i],
];
function purpose(title) {
  if (typeof title !== "string") return null;
  // Prefer the leading assignment verb in "fix review findings" and "review fixes".
  const first = (rules) =>
    rules
      .map(([name, pattern]) => [name, title.search(pattern)])
      .filter(([, index]) => index >= 0)
      .sort((a, b) => a[1] - b[1])
      .map(([name]) => name);
  const [role] = first(actions);
  const topics = first(areas);
  const area = topics[0];
  if (!role && !area) return null;
  return {
    role,
    topics,
    name: role && area ? area + " " + role.toLowerCase() : role || area,
  };
}

function readChildren(db, columns, parentIds) {
  const children = new Map();
  if (
    !parentIds.length ||
    !has(
      columns.subagents,
      "subagent_id",
      "thread_id",
      "run_id",
      "child_thread_id",
      "origin",
      "status",
      "started_at",
      "completed_at",
      "payload_json",
    )
  )
    return children;
  const task = field("d", "delegatedTaskId");
  const rows = db
    .prepare(
      `
    SELECT s.run_id, s.subagent_id, s.status,
      CASE WHEN NOT EXISTS (
        SELECT 1 FROM ${tables.threads} t WHERE t.thread_id = s.child_thread_id AND t.deleted_at IS NOT NULL
      ) THEN s.child_thread_id END AS child_thread_id,
      s.started_at, s.completed_at, ${selection(columns.subagents, "s")},
      substr(${field("s", "title")}, 1, 200) AS assignment_title,
      ${field("s", "model")} AS subagent_model,
      ${providerModel(columns.providerTurns, "c")} AS executed_model,
      ${field("c", "modelSelection.model")} AS child_model,
      ${accountOf(columns.runs, "c")} AS child_account,
      ${field("c", "modelSelection.options")} AS child_options
    FROM ${tables.subagents} s
    -- Scan children once. Starting with runs rescans busy threads for every turn.
    CROSS JOIN ${tables.runs} r ON r.run_id = s.run_id AND r.thread_id = s.thread_id
    LEFT JOIN ${tables.runs} c ON c.run_id = (
      SELECT d.run_id FROM ${tables.runs} d
      WHERE d.thread_id = s.child_thread_id AND (
        ${task} = s.subagent_id OR (
          d.ordinal = 1 AND ${task} IS NULL
          -- T3 records the child and its first turn a few milliseconds apart.
          AND abs(julianday(d.requested_at) - julianday(s.started_at)) * 86400 < 2
        )
      )
      ORDER BY (d.ordinal = 1), d.ordinal DESC LIMIT 1
    )
    WHERE s.run_id IN (SELECT value FROM json_each(?))
      AND s.origin IN ('app_owned', 'provider_native')
      AND ${notScripted(columns.workflowSteps, "s.child_thread_id", "c.run_id")}
    ORDER BY s.run_id, s.started_at, s.subagent_id
  `,
    )
    .all(JSON.stringify(parentIds));
  for (const row of rows) {
    if (!projectionId(row.subagent_id)) continue;
    const group = children.get(row.run_id) ?? [];
    group.push(row);
    children.set(row.run_id, group);
  }
  return children;
}

function step(row, id, label) {
  let options;
  try {
    options = JSON.parse(row.child_options ?? row.options);
  } catch {
    options = null;
  }
  const effort = Array.isArray(options)
    ? options.find((option) => efforts.has(option?.id))?.value
    : null;
  return {
    id,
    label,
    kind: "agent",
    attempts: timestamp(row.started_at) ? 1 : 0,
    status: statuses.has(row.status)
      ? row.status
      : // A provider's own subagent reports idle once its turn has finished.
        row.status === "idle" && timestamp(row.completed_at)
        ? "completed"
        : "unknown",
    start: timestamp(row.started_at),
    end: timestamp(row.completed_at),
    model:
      modelId(row.executed_model) ??
      modelId(row.child_model) ??
      modelId(row.model) ??
      modelId(row.subagent_model),
    account: identifier(row.child_account) ?? identifier(row.account),
    attribution: {
      model: modelId(row.executed_model) ? "observed" : "selection",
      account: identifier(row.child_account) ? "turn" : "selection",
      effort: "selection",
    },
    effort: identifier(effort),
    capacity: [],
    summary: null,
  };
}

// Read reasons for failed steps only. An error that T3 recovered from is not
// the cause of a failure.
function readFailures(db, columns, threadIds) {
  const errors = new Map();
  if (
    !threadIds.length ||
    !has(
      columns.items,
      "thread_id",
      "run_id",
      "type",
      "status",
      "updated_at",
      "payload_json",
    )
  )
    return () => null;
  const rows = db
    .prepare(
      `
    SELECT i.thread_id, i.run_id, i.updated_at,
      ${field("i", "failure.class")} AS kind,
      substr(${field("i", "failure.message")}, 1, 400) AS message,
      ${field("i", "failure.code")} AS code
    FROM json_each(?) j
    CROSS JOIN ${tables.items} i ON i.thread_id = j.value
    WHERE i.type = 'error' AND i.status IN ('failed', 'interrupted')
    ORDER BY i.updated_at DESC
  `,
    )
    .all(JSON.stringify([...new Set(threadIds)]));
  for (const { thread_id, run_id, updated_at, kind, message, code } of rows) {
    const reason = failureReason(kind, message, code);
    if (!reason) continue;
    if (!errors.has(thread_id)) errors.set(thread_id, []);
    errors
      .get(thread_id)
      .push({ run: run_id, time: Date.parse(updated_at), reason });
  }
  // A child can take several turns before it stops, so match on its own time
  // span. A main turn has an exact run ID.
  return (thread, match) =>
    errors
      .get(thread)
      ?.find(({ run, time }) =>
        match.run
          ? run === match.run
          : time >= Date.parse(match.start) &&
            time <= Date.parse(match.end) + 5000,
      )?.reason ?? null;
}

// Only open requests matter. The request text itself stays in T3.
function markRequests(db, columns, runs) {
  if (
    !runs.length ||
    !has(columns.requests, "thread_id", "kind", "status", "created_at")
  )
    return;
  const open = new Map(
    db
      .prepare(
        `SELECT thread_id, kind, created_at FROM ${tables.requests}
         WHERE status = 'pending' ORDER BY created_at DESC`,
      )
      .all()
      .map((row) => [row.thread_id, row]),
  );
  if (!open.size) return;
  for (const run of runs) {
    for (const step of run.steps) {
      if (!isLive(step)) continue;
      const request = open.get(step.parentId ? step.threadId : run.threadId);
      if (!request) continue;
      step.request = {
        kind:
          { user_input: "question", auth_refresh: "sign-in" }[request.kind] ??
          "approval",
        since: timestamp(request.created_at),
      };
    }
  }
}

// Only explicit references join turns. A thread can contain many independent requests.
function processes(rows) {
  const indexed = new Map(rows.map((row) => [row.run_id, row]));
  const groups = new Map();
  for (const row of rows) {
    let root = row;
    while (true) {
      const previous = indexed.get(root.resume || root.trigger);
      if (
        !previous ||
        previous.thread_id !== root.thread_id ||
        !(previous.ordinal < root.ordinal)
      )
        break;
      root = previous;
    }
    const group = groups.get(root.run_id) ?? [];
    group.push(row);
    groups.set(root.run_id, group);
  }
  return [...groups.values()].map((group) =>
    group.sort((a, b) => a.ordinal - b.ordinal),
  );
}

function combine(turns) {
  if (turns.length === 1) return turns[0].run;
  const first = turns[0].run;
  const last = turns.at(-1).run;
  const skill = turns.find((t) => t.run.source === "skill")?.run;
  const ids = new Map(
    turns.map(({ row }, i) => [
      row.run_id,
      i ? "turn:" + row.ordinal : "parent",
    ]),
  );
  const byRun = new Map(turns.map(({ row, run }) => [row.run_id, run]));
  const steps = turns.flatMap(({ row, run }, i) => {
    const [agent, ...children] = run.steps;
    const id = ids.get(row.run_id);
    const trigger =
      !row.resume &&
      byRun.get(row.trigger)?.steps.find((s) => s.id === "child:" + row.task);
    const action = !i ? "Start" : row.resume ? "Resume" : "Follow-up";
    return [
      {
        ...agent,
        id,
        label: action + " #" + row.ordinal,
        turn: row.ordinal,
        continuationId: trigger?.id ?? ids.get(row.resume || row.trigger),
      },
      ...children.map((child) => ({
        ...child,
        parentId: id,
        turn: row.ordinal,
      })),
    ];
  });
  const live = turns.some((t) => isLive(t.run));
  return {
    ...first,
    ...(skill && {
      source: skill.source,
      workflow: skill.workflow,
      title: skill.title,
      confidence: skill.confidence,
      evidence: skill.evidence,
    }),
    turnCount: turns.length,
    latestStart: last.start,
    status: live ? (isLive(last) ? last.status : "running") : last.status,
    end: live
      ? null
      : (turns
          .map((t) => t.run.end)
          .filter(Boolean)
          .sort()
          .at(-1) ?? null),
    steps,
  };
}

export function readThreads(
  db,
  cache = new Map(),
  limit = threadHistoryPageSize,
) {
  const columns = schema(db);
  if (
    !has(
      columns.runs,
      "run_id",
      "thread_id",
      "ordinal",
      "status",
      "requested_at",
      "completed_at",
      "payload_json",
    ) ||
    !has(columns.threads, "thread_id", "project_id", "deleted_at")
  )
    return { runs: [], hasMore: false };

  const scriptFilter = notScripted(
    columns.workflowSteps,
    "r.thread_id",
    "r.run_id",
  );
  const hasSubagents = has(
    columns.subagents,
    "thread_id",
    "run_id",
    "origin",
    "status",
  );
  const hasProjects = has(columns.projects, "project_id", "title");
  const delegations = new Map();
  if (hasSubagents) {
    for (const row of db
      .prepare(
        `
      SELECT run_id, thread_id, status FROM ${tables.subagents}
      WHERE run_id IS NOT NULL AND origin IN ('app_owned', 'provider_native')
    `,
      )
      .iterate()) {
      const group = delegations.get(row.run_id) ?? new Map();
      group.set(row.thread_id, group.get(row.thread_id) || isLive(row));
      delegations.set(row.run_id, group);
    }
  }

  const messages = has(
    columns.messages,
    "message_id",
    "thread_id",
    "run_id",
    "role",
    "payload_json",
  );
  const candidates = db
    .prepare(
      `
    SELECT r.run_id, r.thread_id, r.ordinal, r.status, r.completed_at, r.requested_at,
      coalesce(${field("r", "manualContinuationOfRunId")}, ${field("r", "usageLimitContinuationOfRunId")}, ${field("r", "restartContinuationOfRunId")}) AS resume,
      ${messages ? field("m", "delegatedCompletion.parentRunId") : "NULL"} AS trigger,
      ${messages ? field("m", "delegatedCompletion.taskIds[0]") : "NULL"} AS task,
      ${field("r", "startedAt")} AS started_at
    FROM ${tables.runs} r
    JOIN ${tables.threads} t ON t.thread_id = r.thread_id
    ${
      messages
        ? `LEFT JOIN ${tables.messages} m ON m.message_id = ${field("r", "userMessageId")}
      AND m.thread_id=r.thread_id AND m.run_id=r.run_id AND m.role='user'
      AND instr(m.payload_json,'delegatedCompletion')>0`
        : ""
    }
    WHERE t.deleted_at IS NULL AND ${scriptFilter}
    ORDER BY r.requested_at DESC, r.run_id DESC
  `,
    )
    .all()
    .filter((row) => projectionId(row.run_id) && projectionId(row.thread_id));
  for (const row of candidates)
    row.start = timestamp(row.started_at) ?? timestamp(row.requested_at);
  candidates.sort(newestFirst);
  if (cache.size) {
    const retained = new Set(candidates.map(({ run_id }) => run_id));
    for (const id of cache.keys()) if (!retained.has(id)) cache.delete(id);
  }

  const readSkills = skillReader(db, columns.items, cache);
  const parents = db.prepare(`
    SELECT r.run_id,
      ${selection(columns.runs, "r")},
      ${providerModel(columns.providerTurns, "r")} AS executed_model,
      ${columns.threads.has("title") ? "t.title" : "NULL"} AS thread_title,
      ${hasProjects ? "p.title" : "NULL"} AS project
    FROM json_each(?) j
    CROSS JOIN ${tables.runs} r ON r.run_id = j.value
    JOIN ${tables.threads} t ON t.thread_id = r.thread_id
    ${hasProjects ? `LEFT JOIN ${tables.projects} p ON p.project_id = t.project_id` : ""}
  `);

  function readBatch(groups) {
    if (!groups.length) return [];
    const skills = readSkills(groups.flat());
    const selected = groups.filter((group) =>
      group.some(
        ({ run_id, thread_id }) =>
          skills.has(run_id) || delegations.get(run_id)?.has(thread_id),
      ),
    );
    const parentIds = selected.flat().map((row) => row.run_id);
    if (!parentIds.length) return [];
    const children = readChildren(db, columns, parentIds);
    const metadata = new Map(
      parents.all(JSON.stringify(parentIds)).map((row) => [row.run_id, row]),
    );
    const unsuccessful = (row) =>
      ["failed", "interrupted"].includes(row.status);
    const failureOf = readFailures(
      db,
      columns,
      [
        ...selected
          .flat()
          .filter(unsuccessful)
          .map((row) => row.thread_id),
        ...[...children.values()]
          .flat()
          .filter(unsuccessful)
          .map((row) => row.child_thread_id),
      ].filter(Boolean),
    );
    function buildTurn(row) {
      row = { ...row, ...metadata.get(row.run_id) };
      const childRows = children.get(row.run_id) ?? [];
      const skill = skills.get(row.run_id);

      const parent = step(row, "parent", "Parent agent");
      parent.start ??= timestamp(row.requested_at);
      const failure =
        unsuccessful(row) && failureOf(row.thread_id, { run: row.run_id });
      if (failure) parent.failure = failure;
      const childSteps = childRows.map((child, i) => {
        const assignment = purpose(agentTitle(child.assignment_title));
        const childFailure =
          unsuccessful(child) &&
          failureOf(child.child_thread_id, {
            start: child.started_at,
            end: child.completed_at,
          });
        const label = assignment
          ? `${assignment.name} #${i + 1}`
          : `Child agent ${i + 1}`;
        return {
          ...step(child, `child:${child.subagent_id}`, label),
          name: agentTitle(child.assignment_title),
          ...(childFailure && { failure: childFailure }),
          assignment,
          parentId: parent.id,
          threadId: projectionId(child.child_thread_id),
        };
      });
      const activeChild = childSteps.some(isLive);
      const end = activeChild
        ? null
        : ([parent.end, ...childSteps.map(({ end }) => end)]
            .filter(Boolean)
            .sort()
            .at(-1) ?? null);
      const project =
        typeof row.project === "string" &&
        /^[\p{L}\p{N}][\p{L}\p{N} ._()-]{0,79}$/u.test(row.project)
          ? row.project
          : null;
      return {
        id: `thread:${row.run_id}`,
        workflow: skill?.workflow ?? "delegation",
        confidence: skill?.confidence ?? "confirmed",
        evidence:
          skill?.evidence ?? "Child agents recorded by T3 for this turn",
        source: skill ? "skill" : "delegation",
        // The export uses title. The dashboard prefers the thread's own name.
        title: skill ? workflowTitles[skill.workflow] : "Delegation",
        name: titleText(row.thread_title),
        status: activeChild && !isLive(parent) ? "running" : parent.status,
        start: parent.start,
        end: isLive(parent) ? null : end,
        project,
        threadId: row.thread_id,
        parent: parent.account,
        steps: [parent, ...childSteps],
      };
    }
    return selected.flatMap((group) => {
      const turns = group.map((row) => ({ row, run: buildTurn(row) }));
      return turns.some(
        ({ run }) => run.source === "skill" || run.steps.length > 1,
      )
        ? [combine(turns)]
        : [];
    });
  }

  const possibleLive = [];
  const history = [];
  for (const group of processes(candidates)) {
    const active = group.some(
      (row) => isLive(row) || delegations.get(row.run_id)?.get(row.thread_id),
    );
    (active ? possibleLive : history).push(group);
  }
  const live = [];
  const finished = [];
  for (const run of readBatch(possibleLive))
    (isLive(run) ? live : finished).push(run);
  // Some candidate turns have neither skill evidence nor a visible child.
  // Verify one additional finished run so hasMore reflects visible history.
  for (let i = 0, found = 0; i < history.length && found <= limit; i += 128) {
    const rows = readBatch(history.slice(i, i + 128));
    found += rows.length;
    finished.push(...rows);
  }
  markRequests(db, columns, live);
  finished.sort(newestFirst);
  return {
    runs: live.concat(finished.slice(0, limit)),
    hasMore: finished.length > limit,
  };
}
