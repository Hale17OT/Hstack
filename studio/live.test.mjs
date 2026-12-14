import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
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
    const stream = async () => {
      const res = await fetch(url + "/events", {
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
  },
);
