import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { controller, executionRequest } from "./execution.mjs";
import { templates } from "./workflow.js";

const start = {
  action: "start",
  project: "example",
  provider: "parent",
  root: "/example",
  workflow: "project-delivery",
  task: 'Check "100%" & $USER\nnext line',
  key: crypto.randomUUID(),
};
function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), "execution-"));
  const db = join(dir, "test.sqlite");
  const sql = new DatabaseSync(db);
  t.after(() => {
    sql.close();
    rmSync(dir, { recursive: true, force: true });
  });
  sql.exec(
    "CREATE TABLE projection_projects(project_id,title,workspace_root,deleted_at,archived_at); INSERT INTO projection_projects VALUES ('example','Demo','/example',NULL,NULL),('old','Hidden','/old',NULL,1); CREATE TABLE workflow_runs(run_id,workflow,version,engine_tag,status,input_json); INSERT INTO workflow_runs VALUES ('r','project-delivery',11,'project-delivery@11','waiting','{\"parentProviderInstanceId\":\"parent\"}')",
  );
  const calls = [];
  const command =
    async () =>
    async (action, ...args) => {
      calls.push([action, ...args]);
      if (action === "questions")
        return ["r", "other"].map((runId) => ({
          runId,
          name: "ask",
          askedAt: "now",
          request: {
            title: "Clarify",
            data: "secret",
            choices: ["Stop", { value: "Details", requireReason: true }],
          },
        }));
      if (action === "signal") return "Delivered.";
      return {
        run: {
          workflow: action === "start" ? args[0] : start.workflow,
          runId: "r",
          status: "running",
          result: "secret",
        },
      };
    };
  return { sql, calls, control: controller({ db, parent: "parent", command }) };
}

test("launch routes use fixed CLI arguments, allowlisted payloads and a reusable key", async (t) => {
  const { calls, control } = fixture(t);
  assert.deepEqual(
    (await control()).projects.map((p) => p.id),
    ["example"],
  );
  for (const changes of [
    { project: "old" },
    { root: "/wrong" },
    { provider: "other" },
    { task: " " },
    { key: "x" },
    { workflow: "hooks" },
    { workflow: "studio-designer", draft: {} },
    { workflow: "design-studio" },
  ]) {
    await assert.rejects(control({ ...start, ...changes }));
  }
  assert.equal(calls.length, 0);
  const body = {
    ...start,
    parentProviderInstanceId: "attacker",
    allowFable: true,
  };
  assert.deepEqual(await control(body), { runId: "r", status: "running" });
  await control(body);
  assert.deepEqual(calls[0], calls[1]);
  assert.deepEqual(calls[0], [
    "start",
    start.workflow,
    "--key",
    "studio-" + start.key,
    "--input",
    JSON.stringify({
      project: start.project,
      task: start.task,
      parentProviderInstanceId: "parent",
    }),
    "--json",
  ]);
  await control({
    ...start,
    key: crypto.randomUUID(),
    workflow: "design-studio",
    destination: "Page 2",
    tool: "figma",
    writer: "astra",
    targetScore: 9,
  });
  assert.equal(JSON.parse(calls.at(-1)[5]).targetScore, 9);
  assert.equal(JSON.parse(calls.at(-1)[5]).destination, "Page 2");
  await control({
    ...start,
    key: crypto.randomUUID(),
    workflow: "studio-designer",
    draft: templates[0],
  });
  assert.deepEqual(JSON.parse(JSON.parse(calls.at(-1)[5]).draft), templates[0]);
});

test("only answer the current question, enforce its note, and scope controls to the live run", async (t) => {
  const { sql, calls, control } = fixture(t);
  sql.exec("ALTER TABLE workflow_runs ADD COLUMN idempotency_key");
  sql
    .prepare("UPDATE workflow_runs SET idempotency_key=?")
    .run("studio-" + start.key);
  assert.deepEqual(await control({ action: "lookup", key: start.key }), {
    runId: "r",
    status: "waiting",
  });
  assert.deepEqual(
    await control({ action: "lookup", key: crypto.randomUUID() }),
    { runId: null },
  );
  const answer = {
    action: "answer",
    runId: "r",
    name: "ask",
    askedAt: "now",
    choice: "Details",
    reason: "yes",
  };
  const response = await control({ action: "questions", runId: "r" });
  assert.equal(response.questions.length, 1);
  assert.ok(!JSON.stringify(response).includes("secret"));
  for (const change of [
    { askedAt: "old" },
    { choice: "bad" },
    { reason: " " },
    { runId: "other" },
    { action: "resume" },
  ])
    await assert.rejects(control({ ...answer, ...change }));
  assert.ok(calls.every((c) => c[0] === "questions"));
  assert.deepEqual(await control(answer), { delivered: true });
  const signal = calls.at(-1);
  assert.deepEqual(signal.slice(0, -1), [
    "signal",
    '{"choice":"Details","reason":"yes"}',
    "--run",
    "r",
    "--wait",
    "ask",
    "--id",
  ]);
  await control(answer);
  assert.deepEqual(calls.at(-1), signal);
  sql.exec("UPDATE workflow_runs SET status='paused'");
  await control({ action: "resume", runId: "r" });
  await control({ action: "cancel", runId: "r" });
  assert.deepEqual(calls.slice(-2), [
    ["resume", "r", "--json"],
    ["cancel", "r", "--json"],
  ]);
  for (const change of [
    "status='completed'",
    "status='running', input_json='{}'",
    "workflow='other'",
  ]) {
    sql.exec("UPDATE workflow_runs SET " + change);
    await assert.rejects(control({ action: "cancel", runId: "r" }));
  }
});

test("HTTP actions require same origin and JSON, default off, redacting failures", async (t) => {
  let control = controller({});
  const server = createServer((req, res) =>
    executionRequest(req, res, control, req.headers.host),
  );
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const origin = "http://127.0.0.1:" + server.address().port;
  const post = (headers = {}, body = JSON.stringify(start)) =>
    fetch(origin + "/execution", {
      method: "POST",
      headers: {
        origin,
        "x-studio": "execution",
        "content-type": "application/json",
        ...headers,
      },
      body,
    });
  assert.equal((await post()).status, 403);
  control = async () => {
    throw Error(start.task);
  };
  for (const headers of [
    { origin: "null" },
    { origin: "https://example.org" },
    { "content-type": "text/plain" },
    { "x-studio": "usage" },
  ])
    assert.equal((await post(headers)).status, 403);
  assert.equal((await post({}, "{")).status, 400);
  const res = await post();
  assert.equal(res.status, 503);
  assert.ok(!(await res.text()).includes("100%"));
});
