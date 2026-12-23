import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { at, links, milestones } from "./timeline.js";

test("overlapping steps branch and converge without exposing future decisions", () => {
  const steps = [
    [0, 1],
    [2, 5],
    [3, 4],
    [6, 7],
  ].map(([start, end], i) => ({
    id: String(i),
    start: new Date(start).toISOString(),
    end: new Date(end).toISOString(),
    summary: "approved",
  }));
  assert.deepEqual(links(steps), [
    ["0", "1"],
    ["0", "2"],
    ["1", "3"],
    ["2", "3"],
  ]);
  const events = milestones({ steps });
  assert.equal(at(events, 3)[1].summary, undefined);
  assert.equal(at(events, 5)[2].summary, "approved");
  assert.deepEqual(at(events, 8), steps);
});

test(
  "SSE recovers from missing database, observes WAL commits and reconnects",
  { timeout: 16000 },
  async (t) => {
    const dir = mkdtempSync(join(tmpdir(), "studio-stream-"));
    const path = join(dir, "test.sqlite");
    writeFileSync(join(dir, "environment-id"), "sample-env\n");
    const child = spawn(process.execPath, ["server.mjs"], {
      env: { ...process.env, PORT: "0", HSTACK_DB: path },
      windowsHide: true,
    });
    t.after(async () => {
      child.kill();
      await once(child, "exit");
    });
    const url = String((await once(child.stdout, "data"))[0])
      .trim()
      .split(" ")
      .at(-1);
    assert.equal(
      (
        await fetch(url + "/events", {
          headers: { Origin: "https://example.org" },
        })
      ).status,
      403,
    );
    assert.equal((await fetch(url + "/usage")).status, 404);
    assert.equal((await fetch(url + "/events?limit=150")).status, 400);
    const stream = async (query = "") => {
      const res = await fetch(url + "/events" + query, {
        signal: AbortSignal.timeout(12000),
      });
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      t.after(() => reader.cancel().catch(() => {}));
      let buffer = "";
      return async () => {
        while (
          !buffer.includes("data: ") ||
          !buffer.split("data: ")[1].includes("\n\n")
        ) {
          const chunk = await reader.read();
          assert.ok(!chunk.done);
          buffer += chunk.value;
        }
        const [data, ...rest] = buffer
          .slice(buffer.indexOf("data: ") + 6)
          .split("\n\n");
        buffer = rest.join("\n\n");
        return JSON.parse(data);
      };
    };
    const next = await stream();
    assert.ok((await next()).error);
    const db = new DatabaseSync(path);
    t.after(() => {
      db.close();
      rmSync(dir, { recursive: true, force: true });
    });
    db.exec(`PRAGMA journal_mode=WAL;
 CREATE TABLE workflow_runs(run_id,workflow,version,engine_tag,status,started_at,ended_at,input_json);
 CREATE TABLE workflow_steps(run_id,name,kind,status,attempts,started_at,ended_at,result_json,thread_id,turn_id);
 INSERT INTO workflow_runs VALUES ('a','project-delivery',11,'project-delivery@11','running','2026-01-01T00:00:00Z',null,'{}');
 INSERT INTO workflow_steps VALUES ('a','build','agent','running',1,'2026-01-01T00:00:01Z',null,null,null,null);`);
    assert.equal((await next()).runs[0].steps[0].status, "running");
    db.exec(
      "UPDATE workflow_steps SET status='completed',ended_at='2026-01-01T00:00:12Z'",
    );
    const result = await next();
    assert.equal(result.runs[0].steps[0].status, "completed");
    assert.deepEqual(await (await stream())(), result);
    db.exec(`
      CREATE TABLE orchestration_v2_projection_threads(thread_id,project_id,title,deleted_at,provider_instance_id,payload_json);
      CREATE TABLE orchestration_v2_projection_runs(run_id,thread_id,ordinal,provider,provider_thread_id,status,requested_at,completed_at,payload_json,provider_instance_id);
      CREATE TABLE orchestration_v2_projection_subagents(subagent_id,thread_id,run_id,parent_node_id,provider,provider_thread_id,child_thread_id,origin,status,started_at,completed_at,updated_at,payload_json,driver,provider_instance_id);
      CREATE TABLE orchestration_v2_projection_messages(message_id,thread_id,run_id,node_id,role,streaming,created_at,updated_at,payload_json,search_text);
      CREATE TABLE orchestration_v2_projection_turn_items(turn_item_id,thread_id,run_id,node_id,type,status,updated_at,payload_json);
      INSERT INTO orchestration_v2_projection_threads(thread_id,title,payload_json,deleted_at)
        VALUES('thread:1','Thread title','{}',NULL),('deleted-thread','Thread title','{}','2026-01-02T00:00:00Z');
      INSERT INTO orchestration_v2_projection_runs(run_id,thread_id,status,requested_at,payload_json)
        VALUES ('turn','thread:1','running','2026-01-02T00:00:00Z','{}');
      INSERT INTO orchestration_v2_projection_subagents(subagent_id,thread_id,run_id,status,started_at,payload_json,origin,child_thread_id)
        VALUES ('child','thread:1','turn','running','2026-01-02T00:00:01Z','{}','app_owned','child%:2'),
          ('invalid-child','thread:1','turn','completed','2026-01-02T00:00:02Z','{}','app_owned','../PRIVATE'),
          ('deleted-child','thread:1','turn','completed','2026-01-02T00:00:03Z','{}','app_owned','deleted-thread');
    `);
    const live = await next();
    assert.equal(live.runs.length, 2);
    assert.equal(
      live.runs[0].threadUrl,
      "t3code://threads/sample-env/thread%3A1",
    );
    assert.equal(live.runs[0].source, "delegation");
    assert.equal(
      live.runs[0].steps[1].threadUrl,
      "t3code://threads/sample-env/child%25%3A2",
    );
    assert.equal(live.runs[0].steps[2].threadUrl, undefined);
    assert.equal(live.runs[0].steps[3].threadUrl, undefined);
    assert.equal(live.hasMore, false);
    assert.doesNotMatch(
      JSON.stringify(live),
      /secret request|deleted-thread|\.\.\/PRIVATE/,
    );
    db.exec(
      `UPDATE orchestration_v2_projection_subagents SET status='interrupted', completed_at='2026-01-02T00:01:00Z';
       INSERT INTO orchestration_v2_projection_messages(thread_id,run_id,role,payload_json)
       VALUES ('thread:1','turn','user','{"text":"Use $task-delivery for secret request"}');`,
    );
    const changed = await next();
    assert.equal(changed.runs[0].id, live.runs[0].id);
    assert.equal(changed.runs[0].steps.at(-1).status, "interrupted");
    assert.equal(changed.runs[0].workflow, "task-delivery");
    assert.equal(changed.runs[0].confidence, "inferred");
    assert.ok(!JSON.stringify(changed).includes("secret request"));
    db.exec(`
      WITH RECURSIVE history(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM history WHERE i<101)
      INSERT INTO orchestration_v2_projection_runs(run_id,thread_id,status,requested_at,completed_at,payload_json)
        SELECT 'finished-'||i,'thread:1','completed',datetime('2026-01-03',i||' minutes'),datetime('2026-01-03',i||' minutes'),'{}' FROM history;
      INSERT INTO orchestration_v2_projection_subagents(subagent_id,thread_id,run_id,status,started_at,completed_at,payload_json,origin)
        SELECT 'child-'||run_id,thread_id,run_id,'completed',requested_at,completed_at,'{}','provider_native'
        FROM orchestration_v2_projection_runs WHERE run_id LIKE 'finished-%';
    `);
    const expanded = await (await stream("?limit=200"))();
    const limited = await next();
    assert.equal(limited.runs.length, 102);
    assert.equal(limited.hasMore, true);
    assert.equal(expanded.runs.length, 103);
    assert.equal(expanded.hasMore, false);
    assert.deepEqual(expanded.runs.slice(0, -1), limited.runs);
    assert.equal(expanded.runs.at(-1).id, "thread:finished-1");
    assert.deepEqual(await (await stream())(), limited);
  },
);
