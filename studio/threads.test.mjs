import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { readThreads } from "./threads.mjs";

const prefix = "orchestration_v2_projection_";
const start = "2026-12-13T12:00:00.000Z";
const end = "2026-12-13T12:04:00.000Z";
const childEnd = "2026-12-13T12:05:00.000Z";
const modelSelection = {
  instanceId: "codex-primary",
  model: "requested-model",
  options: [{ id: "reasoningEffort", value: "high" }],
};

function fixture(t) {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  db.exec(`
    CREATE TABLE ${prefix}threads (
      thread_id TEXT PRIMARY KEY, project_id TEXT, deleted_at TEXT, title TEXT
    );
    CREATE TABLE ${prefix}runs (
      run_id TEXT PRIMARY KEY, thread_id TEXT, ordinal INTEGER,
      status TEXT, requested_at TEXT, completed_at TEXT,
      payload_json TEXT, provider_instance_id TEXT
    );
    CREATE TABLE ${prefix}turn_items (
      thread_id TEXT, run_id TEXT, ordinal INTEGER, type TEXT,
      status TEXT, payload_json TEXT, updated_at TEXT DEFAULT '${start}'
    );
    CREATE TABLE ${prefix}subagents (
      subagent_id TEXT PRIMARY KEY, thread_id TEXT, run_id TEXT,
      child_thread_id TEXT, origin TEXT, status TEXT,
      started_at TEXT, completed_at TEXT, payload_json TEXT,
      provider_instance_id TEXT
    );
    CREATE TABLE ${prefix}provider_turns (
      run_attempt_id TEXT, ordinal INTEGER, payload_json TEXT
    );
    CREATE TABLE projection_projects (project_id TEXT PRIMARY KEY, title TEXT);
    CREATE TABLE workflow_steps (thread_id TEXT, turn_id TEXT);
    INSERT INTO projection_projects VALUES ('project', 'Example Project');
  `);
  return db;
}

function run(db, id, thread, overrides = {}) {
  db.prepare(
    `INSERT OR IGNORE INTO ${prefix}threads VALUES (?, 'project', NULL, 'Thread title')`,
  ).run(thread);
  const {
    ordinal = 1,
    status = "completed",
    requested = start,
    completed = end,
    account = "codex-primary",
    ...metadata
  } = overrides;
  db.prepare(`INSERT INTO ${prefix}runs VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(
    id,
    thread,
    ordinal,
    status,
    requested,
    completed,
    JSON.stringify({
      modelSelection,
      startedAt: start,
      userMessage: "PRIVATE-PROMPT",
      ...metadata,
    }),
    account,
  );
}

function item(db, runId, thread, ordinal, type, data, status = "completed") {
  db.prepare(
    `INSERT INTO ${prefix}turn_items (thread_id,run_id,ordinal,type,status,payload_json) VALUES (?, ?, ?, ?, ?, ?)`,
  ).run(thread, runId, ordinal, type, status, JSON.stringify(data));
}

function child(db, id, runId, thread, childThread, status, completed) {
  db.prepare(
    `INSERT INTO ${prefix}subagents VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    thread,
    runId,
    childThread,
    "app_owned",
    status,
    start,
    completed,
    JSON.stringify({ model: "child-selection", prompt: "PRIVATE-CHILD" }),
    "child-account",
  );
}

function read(db, cache) {
  db.exec("PRAGMA query_only = ON; BEGIN");
  try {
    return readThreads(db, cache).runs;
  } finally {
    db.exec("ROLLBACK; PRAGMA query_only = OFF");
  }
}

test("uses completed skill evidence, prioritizes explicit invocation, and keeps private fields out", (t) => {
  const db = fixture(t);
  run(db, "inferred", "one");
  run(db, "confirmed", "two");
  run(db, "mentions", "three");
  run(db, "pending", "four", { status: "running", completed: null });
  item(db, "inferred", "one", 1, "command_execution", {
    input: `"C:\\Windows\\powershell.exe" -Command "Get-Content -LiteralPath 'C:/PRIVATE-HOME/.codex/skills/pstack/SKILL.md', 'skills/design-studio/SKILL.md'"`,
    exitCode: 0,
    output: "PRIVATE-TOOL-OUTPUT",
  });
  item(db, "confirmed", "two", 1, "dynamic_tool", {
    toolName: "Read",
    input: { file_path: "/PRIVATE-HOME/skills/task-delivery/SKILL.md" },
  });
  item(db, "confirmed", "two", 2, "dynamic_tool", {
    toolName: "Skill",
    input: { skill: "project-delivery", args: "PRIVATE-ARGUMENTS" },
  });
  item(db, "confirmed", "two", 3, "dynamic_tool", {
    toolName: "skill",
    input: { name: "later-skill" },
  });
  item(db, "mentions", "three", 1, "user_message", {
    text: "Please use $task-delivery",
  });
  item(db, "mentions", "three", 2, "command_execution", {
    input: "rg notes skills/task-delivery/SKILL.md",
    exitCode: 0,
  });
  item(db, "mentions", "three", 3, "command_execution", {
    input: "Get-Content skills/task-delivery/SKILL.md",
    exitCode: 1,
  });
  item(db, "mentions", "three", 4, "command_execution", {
    input: "Get-Content skills/task-delivery/SKILL.md; echo done",
    exitCode: 0,
  });
  item(db, "mentions", "three", 5, "dynamic_tool", {
    toolName: "t3-code.t3_thread_read",
    input: {},
    output: "skills/design-studio/SKILL.md",
  });
  item(
    db,
    "pending",
    "four",
    1,
    "dynamic_tool",
    {
      toolName: "Skill",
      input: { skill: "design-studio" },
    },
    "running",
  );

  const rows = read(db);
  assert.deepEqual(
    rows.map(({ workflow, source, confidence, project }) => [
      workflow,
      source,
      confidence,
      project,
    ]),
    [
      ["design-studio", "skill", "inferred", "Example Project"],
      ["project-delivery", "skill", "confirmed", "Example Project"],
    ],
  );
  assert.equal(rows[0].parent, "codex-primary");
  assert.equal(rows[0].steps[0].effort, "high");
  assert.doesNotMatch(JSON.stringify(rows), /PRIVATE|SKILL\.md|Get-Content/);

  db.prepare(
    `UPDATE ${prefix}turn_items SET status = 'completed' WHERE run_id = 'pending'`,
  ).run();
  assert.equal(
    read(db).find((row) => row.threadId === "four")?.status,
    "running",
  );
});

test("sends titles as names, keeps export labels generic and never sends prompts", (t) => {
  const db = fixture(t);
  run(db, "turn", "parent");
  for (const [id, title] of [
    ["a", "Implement UI layout"],
    ["b", "Review API fixes"],
    ["c", "Fix review findings"],
    ["p", "/root/client_brief_review"],
    ["z", "Odd\n  title\u0007 " + "x".repeat(300)],
  ]) {
    child(db, id, "turn", "parent", null, "completed", end);
    db.prepare(
      `UPDATE ${prefix}subagents SET payload_json=json_set(payload_json,'$.title',?) WHERE subagent_id=?`,
    ).run(title, id);
  }
  const [result] = read(db);
  assert.deepEqual(
    result.steps.slice(1).map((s) => s.label),
    [
      "UI implementation #1",
      "API review #2",
      "Fix #3",
      "Review #4",
      "Child agent 5",
    ],
  );
  assert.equal(result.name, "Thread title");
  assert.equal(result.title, "Delegation");
  assert.deepEqual(
    result.steps.slice(1, 5).map((s) => s.name),
    [
      "Implement UI layout",
      "Review API fixes",
      "Fix review findings",
      "Client brief review",
    ],
  );
  assert.match(result.steps[5].name, /^Odd title x+$/);
  assert.equal(result.steps[5].name.length, 160);
  assert.doesNotMatch(JSON.stringify(result), /PRIVATE/);
});

test("reports fixed failure reasons without provider messages", (t) => {
  const db = fixture(t);
  run(db, "turn", "parent");
  const failures = [
    ["limit", { class: "usage_limit", message: "PRIVATE plan" }, "failed"],
    [
      "auth",
      { class: "provider_error", message: "PRIVATE refresh token revoked" },
      "failed",
    ],
    ["odd", { class: "made_up", message: "PRIVATE" }, "failed"],
    [
      "recovered",
      { class: "transport_error", message: "PRIVATE" },
      "completed",
    ],
  ];
  for (const [id, failure, status] of failures) {
    run(db, id + "-run", id + "-thread", { delegatedTaskId: id });
    child(db, id, "turn", "parent", id + "-thread", "failed", end);
    // The delegation and its first turn are never recorded at one instant.
    db.prepare(
      `UPDATE ${prefix}runs SET requested_at = ?, payload_json = json_remove(payload_json, '$.delegatedTaskId') WHERE run_id = ?`,
    ).run("2026-12-13T12:00:00.032Z", id + "-run");
    item(db, id + "-run", id + "-thread", 1, "error", { failure }, status);
  }
  const [result] = read(db);
  assert.deepEqual(
    Object.fromEntries(
      result.steps
        .slice(1)
        .map((s) => [s.id.slice("child:".length), s.failure ?? null]),
    ),
    {
      limit: "Usage limit reached",
      auth: "Signed out",
      odd: null,
      recovered: null,
    },
  );
  assert.equal(result.steps[1].attribution.account, "turn");
  assert.doesNotMatch(JSON.stringify(result), /PRIVATE|made_up/);
});

test("marks only live steps with an open request, without its contents", (t) => {
  const db = fixture(t);
  db.exec(`CREATE TABLE ${prefix}runtime_requests (
    thread_id TEXT, kind TEXT, status TEXT, created_at TEXT, payload_json TEXT
  )`);
  run(db, "turn", "parent", { status: "running", completed: null });
  run(db, "old", "finished");
  child(db, "a", "turn", "parent", "child-a", "running", null);
  child(db, "b", "turn", "parent", "child-b", "running", null);
  child(db, "c", "old", "finished", "child-c", "completed", end);
  const ask = db.prepare(
    `INSERT INTO ${prefix}runtime_requests VALUES (?, ?, ?, ?, '{"q":"PRIVATE"}')`,
  );
  ask.run("child-a", "user_input", "pending", start);
  ask.run("child-b", "command", "resolved", start);
  ask.run("child-c", "command", "pending", start);
  const rows = read(db);
  const requests = rows
    .flatMap((r) => r.steps)
    .filter((s) => s.request)
    .map((s) => [s.id, s.request]);
  assert.deepEqual(requests, [["child:a", { kind: "question", since: start }]]);
  assert.doesNotMatch(JSON.stringify(rows), /PRIVATE/);
});

test("a finished native subagent is complete and helper skills never outrank a delivery", (t) => {
  const db = fixture(t);
  run(db, "turn", "parent");
  child(db, "native", "turn", "parent", null, "idle", end);
  for (const [i, skill] of ["task-delivery", "pr-delivery"].entries())
    item(db, "turn", "parent", i + 1, "dynamic_tool", {
      toolName: "Skill",
      input: { skill },
    });
  run(db, "only-helper", "other");
  item(db, "only-helper", "other", 1, "dynamic_tool", {
    toolName: "Skill",
    input: { skill: "commit-catchup" },
  });
  const rows = read(db);
  assert.deepEqual(rows.map((r) => r.workflow).sort(), [
    "commit-catchup",
    "task-delivery",
  ]);
  assert.equal(
    rows.find((r) => r.workflow === "task-delivery").steps[1].status,
    "completed",
  );
});

test("joins children by the parent turn and preserves live and completed execution metadata", (t) => {
  const db = fixture(t);
  const first = "turn:very-long:" + "a".repeat(120);
  const childId = "node:spawn%3A" + "b".repeat(130);
  run(db, first, "parent-thread", { activeAttemptId: "parent-attempt" });
  run(db, "later-turn", "parent-thread", { ordinal: 2 });
  run(db, "child-turn", "child-thread", {
    delegatedTaskId: childId,
    activeAttemptId: "child-attempt",
    account: "actual-child-account",
  });
  child(db, childId, first, "parent-thread", "child-thread", "running", null);
  child(db, "native-child", first, "parent-thread", null, "completed", end);
  db.prepare(
    `UPDATE ${prefix}subagents SET origin = 'provider_native' WHERE subagent_id = 'native-child'`,
  ).run();
  db.exec(`INSERT INTO ${prefix}provider_turns VALUES
    ('parent-attempt', 1, '{"model":"old-model"}'),
    ('parent-attempt', 2, '{"model":"executed-parent"}'),
    ('child-attempt', 1, '{"model":"provider/executed-child"}')`);
  const [live] = read(db);
  assert.equal(read(db).length, 1);
  assert.equal(live.source, "delegation");
  assert.equal(live.confidence, "confirmed");
  assert.equal(live.status, "running");
  assert.equal(live.end, null);
  const [parent, native, delegated] = live.steps;
  assert.equal(parent.status, "completed");
  assert.equal(parent.model, "executed-parent");
  assert.equal(native.model, "child-selection");
  assert.equal(delegated.model, "provider/executed-child");
  assert.equal(delegated.account, "actual-child-account");
  assert.equal(delegated.threadId, "child-thread");
  assert.deepEqual(
    [delegated.parentId, native.parentId],
    [parent.id, parent.id],
  );

  db.prepare(
    `UPDATE ${prefix}subagents SET status = 'completed', completed_at = ? WHERE subagent_id = ?`,
  ).run(childEnd, childId);
  const [completed] = read(db);
  assert.equal(completed.status, "completed");
  assert.equal(completed.end, childEnd);
  assert.equal(read(db)[0].id, live.id);
});

test("recognizes literal PowerShell and sed reads without accepting shell code", (t) => {
  const db = fixture(t);
  const commands = [
    [
      "ps",
      `Get-Content -Encoding UTF8 -LiteralPath 'C:/PRIVATE HOME/skills/task-delivery/SKILL.md' -Raw`,
      true,
    ],
    [
      "ps-trailing",
      `Get-Content "skills/task-delivery/SKiLL.md" -Encoding 'utf8NoBOM' -Raw`,
      true,
    ],
    [
      "sed",
      `sed -n '1,80p' -- '/PRIVATE HOME/skills/task-delivery/SKILL.md'`,
      true,
    ],
    [
      "sed-exec",
      `sed -n '1e cat /skills/task-delivery/SKILL.md' /dev/null`,
      false,
    ],
    ["sed-pipe", `sed -n '1p' /skills/task-delivery/SKILL.md | head`, false],
    [
      "ps-dynamic",
      `Get-Content -Encoding $encoding skills/task-delivery/SKILL.md`,
      false,
    ],
    [
      "ps-chained",
      `Get-Content skills/task-delivery/SKILL.md -Raw; echo done`,
      false,
    ],
  ];
  for (const [id, input] of commands) {
    run(db, id, id);
    item(db, id, id, 1, "command_execution", { input, exitCode: 0 });
  }
  const result = read(db);
  assert.deepEqual(
    new Set(result.map(({ threadId }) => threadId)),
    new Set(commands.filter(([, , accepted]) => accepted).map(([id]) => id)),
  );
  assert.ok(
    result.every(
      ({ confidence, workflow }) =>
        confidence === "inferred" && workflow === "task-delivery",
    ),
  );
  assert.doesNotMatch(
    JSON.stringify(result),
    /PRIVATE HOME|SKILL\.md|Get-Content/,
  );
});

test("refreshes the skill match when evidence arrives or changes after the turn finished", (t) => {
  const db = fixture(t);
  const cache = new Map();
  run(db, "closed", "thread");
  item(
    db,
    "closed",
    "thread",
    1,
    "command_execution",
    {
      input: "cat /skills/task-delivery/SKILL.md",
      exitCode: 0,
    },
    "running",
  );
  assert.deepEqual(read(db, cache), []);
  assert.equal(cache.size, 1);
  db.exec(`UPDATE ${prefix}turn_items SET status = 'completed'`);
  assert.equal(read(db, cache)[0].workflow, "task-delivery");
  db.exec(
    `UPDATE ${prefix}turn_items SET updated_at = '${end}', payload_json = '{"input":"cat /skills/project-delivery/SKILL.md","exitCode":0}'`,
  );
  assert.equal(read(db, cache)[0].workflow, "project-delivery");
  item(db, "closed", "thread", 2, "dynamic_tool", {
    toolName: "Skill",
    input: { skill: "design-studio" },
  });
  const [confirmed] = read(db, cache);
  assert.equal(confirmed.workflow, "design-studio");
  assert.equal(confirmed.confidence, "confirmed");
  assert.doesNotMatch(JSON.stringify([...cache]), /SKILL\.md|cat /);
});

test("excludes scripted turns while retaining unrelated turns on a reused thread", (t) => {
  const db = fixture(t);
  run(db, "scripted", "shared");
  run(db, "independent", "shared", { ordinal: 2 });
  run(db, "legacy", "legacy-thread");
  for (const [id, thread] of [
    ["scripted", "shared"],
    ["independent", "shared"],
    ["legacy", "legacy-thread"],
  ]) {
    item(db, id, thread, 1, "dynamic_tool", {
      toolName: "Skill",
      input: { skill: "design-studio" },
    });
    child(db, `child-${id}`, id, thread, null, "completed", end);
  }
  db.exec(
    `INSERT INTO workflow_steps VALUES ('shared', 'scripted'), ('legacy-thread', NULL)`,
  );
  const [result, ...rest] = read(db);
  assert.deepEqual(rest, []);
  assert.equal(result.id, "thread:independent");
  assert.equal(result.steps.length, 2);
});

test("tolerates missing optional tables, malformed JSON, and unsafe project labels", (t) => {
  const db = fixture(t);
  assert.deepEqual(read(db), []);
  db.exec(`
    DROP TABLE workflow_steps;
    DROP TABLE ${prefix}subagents;
    DROP TABLE ${prefix}provider_turns;
    UPDATE projection_projects SET title = 'C:/PRIVATE-PATH';
  `);
  run(db, "run", "thread");
  db.exec(`
    UPDATE ${prefix}runs SET payload_json = 'malformed';
    INSERT INTO ${prefix}turn_items (thread_id,run_id,ordinal,type,status,payload_json) VALUES ('thread', 'run', 1, 'dynamic_tool', 'completed', 'bad-json');
  `);
  item(db, "run", "thread", 2, "dynamic_tool", {
    toolName: "skill",
    input: { name: "task-delivery" },
  });
  const [result] = read(db);
  assert.equal(result.project, null);
  assert.equal(result.steps[0].model, null);
  assert.equal(result.steps[0].account, "codex-primary");
  db.exec(`DROP TABLE ${prefix}turn_items; DROP TABLE projection_projects`);
  assert.deepEqual(read(db), []);
  db.exec(`DROP TABLE ${prefix}runs`);
  assert.deepEqual(read(db), []);
});

test("later turns ignore thread-wide workStartedAt even when startedAt is missing", (t) => {
  const db = fixture(t);
  for (const [ordinal, startedAt] of [
    [1, start],
    [2, null],
  ]) {
    const id = "turn-" + ordinal;
    run(db, id, "shared", {
      ordinal,
      startedAt,
      requested: "2026-12-13T11:59:00.000Z",
      workStartedAt: "2026-12-13T09:00:00.000Z",
    });
    child(db, "agent-" + ordinal, id, "shared", null, "completed", end);
  }
  const runs = read(db);
  assert.deepEqual(
    runs.map((r) => r.start),
    [start, "2026-12-13T11:59:00.000Z"],
  );
  for (const r of runs) assert.equal(r.steps[0].start, r.start);
});

test("processes retain returns, resumes and childless turns across page boundaries", (t) => {
  const db = fixture(t);
  db.exec(
    `CREATE TABLE ${prefix}messages(message_id TEXT PRIMARY KEY, thread_id TEXT, run_id TEXT, role TEXT, payload_json TEXT)`,
  );
  run(db, "root", "one");
  item(db, "root", "one", 1, "dynamic_tool", {
    toolName: "Skill",
    input: { skill: "task-delivery" },
  });
  child(db, "review", "root", "one", "worker", "completed", childEnd);
  run(db, "other", "one", { ordinal: 2, startedAt: end });
  child(db, "separate", "other", "one", "worker2", "completed", childEnd);
  run(db, "return", "one", {
    ordinal: 3,
    startedAt: childEnd,
    userMessageId: "notice",
  });
  db.prepare(
    `INSERT INTO ${prefix}messages VALUES ('notice','one','return','user',?)`,
  ).run(
    JSON.stringify({
      delegatedCompletion: { parentRunId: "root", taskIds: ["review"] },
      text: "PRIVATE",
    }),
  );
  run(db, "resume", "one", {
    ordinal: 4,
    startedAt: childEnd,
    usageLimitContinuationOfRunId: "return",
    status: "running",
    completed: null,
  });
  run(db, "foreign", "two", {
    ordinal: 5,
    manualContinuationOfRunId: "resume",
  });
  const { runs, hasMore } = readThreads(db, new Map(), 0);
  assert.equal(hasMore, true);
  assert.equal(runs.length, 1);
  const [process] = runs;
  assert.equal(process.id, "thread:root");
  assert.equal(process.status, "running");
  assert.equal(process.turnCount, 3);
  assert.equal(process.workflow, "task-delivery");
  assert.deepEqual(
    process.steps.map((s) => s.continuationId),
    [undefined, undefined, "child:review", "turn:3"],
  );
  assert.doesNotMatch(JSON.stringify(process), /PRIVATE/);
  db.exec(
    `UPDATE ${prefix}runs SET status='completed',completed_at='${childEnd}' WHERE run_id='resume'`,
  );
  const page = readThreads(db, new Map(), 1);
  assert.equal(page.runs[0].turnCount, 3);
  assert.equal(page.runs[0].end, childEnd);
  assert.equal(page.hasMore, true);
});
