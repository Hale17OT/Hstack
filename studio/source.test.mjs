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

    const [task] = readRuns(path);
    assert.deepEqual(
      { ...task, steps: undefined },
      {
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
      summary: null,
      capacity: [],
    });
    assert.equal(review.model, codex.model);
    assert.equal(review.effort, "high");
    assert.equal(review.account, "codex-backup");
    assert.equal(review.summary, "Review requested changes · 1 finding");
    assert.equal(verify.model, neon.model);
    assert.equal(verify.summary, "Review passed");
    assert.ok(!JSON.stringify(task).includes(privateText));
  });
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
  const [design] = readRuns(path);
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
  const runs = readRuns(path);
  assert.equal(runs.length, 100);
  assert.equal(runs[0].id, "run-100");
  assert.equal(runs.at(-1).id, "run-1");
  assert.deepEqual(runs[0].steps, []);
});
