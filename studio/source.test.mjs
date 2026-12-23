import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { readRuns } from "./source.mjs";

const start = "2026-12-14T12:00:00.000Z";
const end = "2026-12-14T12:05:00.000Z";
const privateText = "private brief sk-fixture-secret";

function fixture(t) {
  const directory = mkdtempSync(join(tmpdir(), "hstack-source-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  return join(directory, "statev2.sqlite");
}

test("group scripted runs by a known project without disclosing workspace paths", (t) => {
  const path = fixture(t);
  seed(path, ({ db, run }) => {
    db.exec(
      "CREATE TABLE projection_projects(project_id,title,workspace_root); INSERT INTO projection_projects VALUES ('project-id','Billing','/private/repo')",
    );
    run("script", "task-delivery", 10, {
      input: JSON.stringify({ project: "/private/repo" }),
    });
  });
  const [result] = readRuns(path).runs;
  assert.equal(result.project, "Billing");
  assert.ok(!JSON.stringify(result).includes("/private/repo"));
});

test("old paused Designer runs remain manageable without exposing their draft", (t) => {
  const path = fixture(t);
  seed(path, ({ db, run }) => {
    run("old", "studio-designer", 1, {
      started: "2026-01-01T00:00:00Z",
      input: JSON.stringify({ draft: privateText }),
    });
    db.exec("UPDATE workflow_runs SET status='paused', ended_at=NULL");
    for (let i = 0; i < 101; i++) run("recent-" + i, "task-delivery", 10);
  });
  const { runs } = readRuns(path);
  assert.equal(runs.length, 101);
  assert.equal(runs.at(-1).title, "Designer workflow");
  assert.ok(!JSON.stringify(runs).includes(privateText));
});

test("names Designer runs and steps from the draft without its assignments", (t) => {
  const path = fixture(t);
  seed(path, ({ run, step }) => {
    run("draft", "studio-designer", 1, {
      input: JSON.stringify({
        task: privateText,
        draft: JSON.stringify({
          name: "Release readiness",
          nodes: [
            { id: "n1", label: "Approve release?", condition: privateText },
            { id: "n2", label: "Review-the build", assignment: privateText },
          ],
        }),
      }),
    });
    step("draft", "step-n1-v1", undefined, { kind: "ask" });
    step("draft", "step-n1-v2", undefined, { kind: "ask" });
    step("draft", "branch-0-n2-v1", { output: privateText });
    step("draft", "step-gone-v1", undefined);
  });
  const { runs } = readRuns(path);
  assert.equal(runs[0].name, "Release readiness");
  assert.deepEqual(
    Object.fromEntries(runs[0].steps.map((s) => [s.id, s.name])),
    {
      "step-n1-v1": "Approve release?",
      "step-n1-v2": "Approve release?, pass 2",
      "branch-0-n2-v1": "Review-the build",
      "step-gone-v1": undefined,
    },
  );
  assert.ok(!JSON.stringify(runs).includes(privateText));
});

test("paginates finished thread runs independently of live and scripted runs", (t) => {
  const path = fixture(t);
  seed(path, ({ db, run }) => {
    for (let i = 0; i <= 100; i++) run(`script-${i}`, "task-delivery", 10);
    db.exec(`
      ALTER TABLE orchestration_v2_projection_threads ADD COLUMN project_id;
      ALTER TABLE orchestration_v2_projection_threads ADD COLUMN deleted_at;
      INSERT INTO orchestration_v2_projection_threads(thread_id,payload_json) VALUES('t','{}');
      ALTER TABLE orchestration_v2_projection_runs ADD COLUMN ordinal;
      ALTER TABLE orchestration_v2_projection_runs ADD COLUMN requested_at;
      ALTER TABLE orchestration_v2_projection_runs ADD COLUMN completed_at;
      ALTER TABLE orchestration_v2_projection_runs ADD COLUMN status;
      CREATE TABLE orchestration_v2_projection_turn_items(thread_id,run_id,ordinal,type,status,payload_json);
      CREATE TABLE orchestration_v2_projection_subagents(subagent_id,thread_id,run_id,child_thread_id,origin,status,started_at,completed_at,payload_json);
      WITH RECURSIVE turns(i) AS (VALUES(0) UNION ALL SELECT i+1 FROM turns WHERE i<200)
      INSERT INTO orchestration_v2_projection_runs
      SELECT 'r'||i,'t','{}',i,datetime('2026-01-01',i||' minutes'),datetime('2026-01-01',(i+1)||' minutes'),'completed' FROM turns;
      INSERT INTO orchestration_v2_projection_turn_items VALUES
        ('t','r0',1,'dynamic_tool','completed','{"toolName":"Skill","input":{"skill":"design-studio"}}'),
        ('t','r1',2,'command_execution','completed','{"input":"cat /skills/pstack/SKILL.md","exitCode":0}');
      INSERT INTO orchestration_v2_projection_subagents
        SELECT 'agent:'||run_id,'t',run_id,null,'provider_native','completed',requested_at,completed_at,'{}'
        FROM orchestration_v2_projection_runs WHERE ordinal>=2;
      UPDATE orchestration_v2_projection_subagents SET status='running', completed_at=NULL WHERE run_id='r2';
      UPDATE orchestration_v2_projection_runs SET status='failed' WHERE run_id='r2';
      UPDATE orchestration_v2_projection_runs SET status='waiting', completed_at=NULL WHERE run_id='r3';
      CREATE TABLE orchestration_v2_projection_messages(thread_id,run_id,role,payload_json);
      INSERT INTO orchestration_v2_projection_messages VALUES
        ('t','r199','user','{"text":"Please don’t use $task-delivery for this private brief"}'),
        ('t','r198','user','{"text":"Never apply $task-delivery here"}'),
        ('t','r197','user','{"text":"Use $task-delivery for this private brief"}'),
        ('t','r197','user','{"text":"Actually, do not use $task-delivery"}'),
        ('t','r196','user','{"text":"Use $task-delivery for this private brief"}'),
        ('other','r195','user','{"text":"Use $task-delivery for this private brief"}');
    `);
  });
  const cache = new Map();
  const first = readRuns(path, cache);
  assert.equal(first.hasMore, true);
  assert.equal(first.runs.length, 202);
  assert.deepEqual(
    first.runs.slice(0, 2).map(({ id, status, end }) => [id, status, end]),
    [
      ["thread:r3", "waiting", null],
      ["thread:r2", "running", null],
    ],
  );
  assert.equal(
    first.runs.filter(({ source }) => source === "workflow").length,
    100,
  );
  assert.equal(first.runs.at(-1).id, "thread:r101");
  for (const id of ["r199", "r198", "r197", "r195"])
    assert.equal(
      first.runs.find((run) => run.id === `thread:${id}`).source,
      "delegation",
    );
  assert.equal(
    first.runs.find(({ id }) => id === "thread:r196").workflow,
    "task-delivery",
  );
  assert.doesNotMatch(JSON.stringify(first), /private brief/);
  const { runs, hasMore } = readRuns(path, cache, 200);
  assert.equal(hasMore, false);
  assert.equal(runs.length, 300);
  assert.equal(runs.at(-1).workflow, "design-studio");
  assert.equal(runs.at(-1).confidence, "confirmed");
  assert.equal(runs[0].source, "delegation");
  assert.deepEqual(readRuns(path, cache, 200).runs, runs);
});

function seed(path, write) {
  const db = new DatabaseSync(path);
  try {
    db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE workflow_runs (
        run_id TEXT PRIMARY KEY, workflow TEXT NOT NULL, version INTEGER NOT NULL,
        engine_tag TEXT NOT NULL, title TEXT NOT NULL, status TEXT NOT NULL,
        started_at TEXT NOT NULL, ended_at TEXT, input_json TEXT, parent_run_id TEXT
      );
      CREATE TABLE workflow_steps (
        run_id TEXT NOT NULL, name TEXT NOT NULL, kind TEXT NOT NULL, status TEXT NOT NULL,
        started_at TEXT NOT NULL, ended_at TEXT, result_json TEXT, detail TEXT, said TEXT,
        thread_id TEXT, turn_id TEXT, attempts INTEGER DEFAULT 1, PRIMARY KEY (run_id, name)
      );
      CREATE TABLE orchestration_v2_projection_threads (
        thread_id TEXT PRIMARY KEY, provider_instance_id TEXT, payload_json TEXT NOT NULL
      );
      CREATE TABLE orchestration_v2_projection_runs (
        run_id TEXT PRIMARY KEY, thread_id TEXT NOT NULL, payload_json TEXT NOT NULL
      );
    `);
    const runs = db.prepare(
      "INSERT INTO workflow_runs VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    );
    const steps = db.prepare(
      "INSERT INTO workflow_steps VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)",
    );
    write({
      db,
      run(
        id,
        workflow,
        version,
        {
          started = start,
          engine = `${workflow}@${version}`,
          ended = end,
          input = JSON.stringify({
            task: privateText,
            parentProviderInstanceId: "codex-parent",
          }),
        } = {},
      ) {
        runs.run(
          id,
          workflow,
          version,
          engine,
          privateText,
          ended ? "completed" : "running",
          started,
          ended,
          input,
          "parent-workflow-run",
        );
      },
      step(
        id,
        name,
        result,
        {
          kind = "agent",
          status = "completed",
          thread = null,
          turn = null,
          ended = end,
        } = {},
      ) {
        steps.run(
          id,
          name,
          kind,
          status,
          start,
          ended,
          JSON.stringify(result) ?? null,
          privateText,
          privateText,
          thread,
          turn,
        );
      },
    });
  } finally {
    db.close();
  }
}

test("reads WAL routing, fallback checks, original turn models and safe review decisions", (t) => {
  const path = fixture(t);
  const codex = {
    instanceId: "codex-backup",
    model: "gpt-6.2-sol",
    options: [{ id: "reasoningEffort", value: "high" }],
  };
  const neon = {
    instanceId: "antigravity",
    model: "gemini-4-neon",
    options: [{ id: "thought_level", value: "medium" }],
  };
  const quota = {
    instanceId: "codex-backup",
    fiveHourRemaining: 0,
    weeklyRemaining: null,
  };
  seed(path, ({ db, run, step }) => {
    run("task", "task-delivery", 10);
    step(
      "task",
      "build-route",
      {
        candidates: [neon, codex, { ...codex, instanceId: "codex-third" }],
        capacity: [{ ...quota, identity: privateText }],
        primary: neon.model,
      },
      { kind: "step" },
    );
    step("task", "build", undefined, { status: "failed" });
    step("task", "build-retry-1-check-account", false, { kind: "step" });
    step("task", "build-retry-2-check-account", true, { kind: "step" });
    step("task", "build-fallback-2", { summary: privateText });
    step(
      "task",
      "independent-review",
      {
        verdict: "changes-requested",
        findings: [privateText],
        summary: privateText,
      },
      { thread: "review-thread", turn: "review-turn" },
    );
    step(
      "task",
      "verify-review-fixes",
      { verdict: "pass", findings: [], summary: privateText },
      { thread: "review-thread" },
    );
    db.prepare(
      "INSERT INTO orchestration_v2_projection_threads VALUES (?, ?, ?)",
    ).run(
      "review-thread",
      "antigravity",
      JSON.stringify({ modelSelection: neon }),
    );
    db.prepare(
      "INSERT INTO orchestration_v2_projection_runs VALUES (?, ?, ?)",
    ).run(
      "review-turn",
      "review-thread",
      JSON.stringify({ modelSelection: codex }),
    );

    const [task] = readRuns(path).runs;
    assert.deepEqual(
      { ...task, steps: undefined },
      {
        source: "workflow",
        confidence: "confirmed",
        project: null,
        id: "task",
        workflow: "task-delivery",
        title: "Task Delivery",
        status: "completed",
        start,
        end,
        parent: "codex-parent",
        steps: undefined,
      },
    );
    const [route, primary, firstCheck, secondCheck, fallback, review, verify] =
      task.steps;
    assert.deepEqual(route.capacity, [quota]);
    assert.equal(route.summary, "3 route candidates");
    assert.equal(primary.model, neon.model);
    assert.equal(firstCheck.summary, "Account ineligible to continue");
    assert.equal(firstCheck.account, "codex-backup");
    assert.equal(secondCheck.summary, "Account eligible to continue");
    assert.deepEqual(fallback, {
      id: "build-fallback-2",
      label: "Build fallback 2",
      kind: "agent",
      status: "completed",
      attempts: 1,
      start,
      end,
      model: codex.model,
      effort: "high",
      account: "codex-third",
      attribution: { model: "plan", effort: "plan", account: "plan" },
      summary: null,
      capacity: [],
    });
    assert.equal(review.model, codex.model);
    assert.equal(review.attribution.model, "turn");
    assert.equal(verify.attribution.model, "thread");
    assert.equal(review.effort, "high");
    assert.equal(review.account, "codex-backup");
    assert.equal(review.summary, "Review requested changes · 1 finding");
    assert.equal(verify.model, neon.model);
    assert.equal(verify.summary, "Review passed");
    assert.ok(!JSON.stringify(task).includes(privateText));
  });
});

test("reports a Neon vote below the requested minimum", (t) => {
  const path = fixture(t);
  seed(path, ({ run, step }) => {
    run("panel", "design-studio", 6, { input: '{"targetScore":9}' });
    step("panel", "vote-neon-r1", {
      approve: true, score: 8, revision: "r1", changes: "",
    });
  });
  const [vote] = readRuns(path).runs[0].steps;
  assert.equal(vote.model, "gemini-4-neon");
  assert.equal(vote.summary, "Below target r1 (8/10)");
});

test("shows the Opus version each Design Studio version used", (t) => {
  const path = fixture(t);
  seed(path, ({ run, step }) => {
    for (const version of [6, 7]) {
      run(`v${version}`, "design-studio", version);
      step(`v${version}`, "vote-opus-r1", {
        approve: true, score: 8, revision: "r1", changes: "",
      });
    }
  });
  const steps = Object.fromEntries(
    readRuns(path).runs.map((r) => [r.id, r.steps[0]]),
  );
  assert.equal(steps.v6.model, "claude-opus-5-5");
  assert.equal(steps.v7.model, "claude-opus-5-6");
  assert.equal(steps.v7.summary, "Approved r1 (8/10)");
});

test("reads design votes and rendered reviews when optional projections are unavailable", (t) => {
  const path = fixture(t);
  seed(path, ({ db, run, step }) => {
    run("design", "design-studio", 4, { ended: null, input: "{truncated" });
    step(
      "design",
      "vote-astra-r2-codex-account",
      {
        instanceId: "codex-studio",
        fiveHourRemaining: 42,
        weeklyRemaining: 19,
      },
      { kind: "step" },
    );
    step("design", "vote-astra-r2", {
      approve: true,
      revision: "r2",
      changes: "",
      critique: privateText,
    });
    step("design", "vote-fable-r2", undefined, { status: "failed" });
    step("design", "vote-opus-r2", {
      approve: true,
      revision: "r2",
      changes: privateText,
    });
    step("design", "inspect-render-0-opus", {
      pass: false,
      findings: privateText,
    });
    step("design", "inspect-render-1-opus", undefined, {
      status: "running",
      ended: null,
    });
    db.exec(
      "DROP TABLE orchestration_v2_projection_runs; DROP TABLE orchestration_v2_projection_threads",
    );
    db.prepare("UPDATE workflow_steps SET result_json = ? WHERE name = ?").run(
      '{"pass":',
      "inspect-render-1-opus",
    );
  });
  const [design] = readRuns(path).runs;
  const [selection, astra, fable, opus, failedRender, runningRender] =
    design.steps;
  assert.equal(design.parent, null);
  assert.equal(design.end, null);
  assert.deepEqual(selection.capacity, [
    { instanceId: "codex-studio", fiveHourRemaining: 42, weeklyRemaining: 19 },
  ]);
  assert.equal(astra.model, "gpt-6.3-astra");
  assert.equal(astra.effort, "high");
  assert.equal(astra.account, "codex-studio");
  assert.equal(astra.summary, "Approved r2");
  assert.equal(fable.model, "claude-fable-5-2");
  assert.equal(opus.model, "claude-opus-5-5");
  assert.equal(opus.summary, "Changes requested r2");
  assert.equal(failedRender.model, opus.model);
  assert.equal(failedRender.summary, "Rendered review requires changes");
  assert.equal(runningRender.summary, null);
  assert.equal(runningRender.end, null);
  assert.ok(!JSON.stringify(design).includes(privateText));
});

test("limits results after filtering scripted workflows and throws for a missing database", (t) => {
  const path = fixture(t);
  assert.throws(() => readRuns(path), /unable to open database file/i);
  assert.equal(existsSync(path), false);
  seed(path, ({ run }) => {
    const workflows = ["task-delivery", "project-delivery", "design-studio"];
    for (let i = 0; i <= 100; i++) {
      run(`run-${i}`, workflows[i % workflows.length], 4, {
        started: new Date(Date.parse(start) + i * 1000).toISOString(),
      });
    }
    run("unrelated", "codex-routing-smoke", 1, { started: end });
    run("different-engine", "task-delivery", 10, {
      started: end,
      engine: "unrelated@10",
    });
  });
  const runs = readRuns(path).runs;
  assert.equal(runs.length, 100);
  assert.equal(runs[0].id, "run-100");
  assert.equal(runs.at(-1).id, "run-1");
  assert.deepEqual(runs[0].steps, []);
});
