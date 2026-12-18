import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { promisify } from "node:util";
import { validateDraft } from "./workflow.js";

const execute = promisify(execFile);
const workflows = new Set([
  "task-delivery",
  "project-delivery",
  "design-studio",
  "studio-designer",
]);
const active = new Set(["running", "paused", "waiting"]);
const digest = (value) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
class RequestError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}
function requireField(ok, message, status) {
  if (!ok) throw new RequestError(message, status);
}
const validText = (value, max) =>
  typeof value === "string" &&
  value.trim() &&
  value.length <= max &&
  !value.includes("\0");

// Invoke the desktop CLI directly. Never send JSON through cmd.exe or a shell.
export async function t3Command(
  env = process.env,
  platform = process.platform,
) {
  const home = env.T3CODE_HOME || join(homedir(), ".t3");
  const childEnv = { ...env, T3CODE_HOME: home };
  delete childEnv.T3CODE_THREAD_ID;
  const launcher =
    env.T3CODE_CLI_PATH ||
    (platform === "win32" ? join(homedir(), ".t3", "bin", "t3.cmd") : "t3");
  let file = launcher,
    prefix = [];
  if (platform === "win32" && /\.cmd$/i.test(launcher)) {
    const stub = await readFile(launcher, "utf8");
    const command = /^"([^"\r\n]+\.exe)" "([^"\r\n]+\.mjs)" %\*\r?$/im.exec(
      stub,
    );
    if (!command)
      throw new RequestError(
        "Cannot resolve the installed T3 desktop launcher.",
        503,
      );
    file = command[1];
    prefix = [command[2]];
    Object.assign(childEnv, {
      T3CODE_CLI_PATH: launcher,
      ELECTRON_RUN_AS_NODE: "1",
      T3CODE_DESKTOP_CLI_LAUNCHER: "1",
    });
  }
  return async (action, ...args) => {
    const argv = [...prefix, "workflow", action, "--base-dir", home, ...args];
    // Allow for Windows argv quoting, or the single-argument limit on Unix.
    const bytes = argv.reduce(
      (n, arg) => n + Buffer.byteLength(arg) + 3,
      Buffer.byteLength(file),
    );
    requireField(
      bytes <= (platform === "win32" ? 15000 : 100000),
      "Workflow input is too long for the T3 CLI. Shorten the brief or draft.",
    );
    const { stdout } = await execute(file, argv, {
      env: childEnv,
      windowsHide: true,
      timeout: 30000,
      maxBuffer: 4 * 1024 * 1024,
    });
    return action === "signal" ? stdout.trim() : JSON.parse(stdout);
  };
}

function read(dbPath, sql, ...args) {
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    return db.prepare(sql).all(...args);
  } finally {
    db.close();
  }
}
function projects(db) {
  return read(
    db,
    "SELECT project_id AS id,title,workspace_root AS root FROM projection_projects WHERE deleted_at IS NULL AND archived_at IS NULL ORDER BY title",
  );
}
async function launchInput(body, parent, db) {
  const { workflow, project, task, key } = body;
  requireField(workflows.has(workflow), "Choose a supported workflow.");
  requireField(
    typeof key === "string" &&
      /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(key),
    "Invalid launch key.",
  );
  requireField(
    validText(task, 16000),
    "Enter a task of up to 16,000 characters.",
  );
  const target = projects(db).find((p) => p.id === project);
  requireField(target, "Choose an active local T3 project.");
  requireField(
    body.root === target.root && body.provider === parent,
    "Project root or supervising provider changed. Reopen the launch form.",
    412,
  );
  const input = { project, task, parentProviderInstanceId: parent };
  if (workflow === "design-studio") {
    const { tool, destination, writer } = body;
    requireField(
      ["penpot", "figma"].includes(tool) &&
        ["astra", "opus"].includes(writer) &&
        validText(destination, 2000),
      "Choose a design tool and writer and enter the exact destination.",
    );
    if (body.targetScore !== undefined) {
      requireField(
        Number.isFinite(body.targetScore) && body.targetScore >= 1 && body.targetScore <= 10,
        "Enter a minimum score from 1 to 10.",
      );
      input.targetScore = body.targetScore;
    }
    Object.assign(input, { tool, destination, writer });
  }
  if (workflow === "studio-designer") {
    const issues = validateDraft(body.draft);
    requireField(!issues.length, issues[0]?.message);
    const { executionIssues } =
      await import("../workflows/shared/execution.ts");
    const problems = executionIssues(body.draft);
    requireField(!problems.length, problems[0]);
    input.draft = JSON.stringify(body.draft);
  }
  return input;
}
function result(reply, workflow, id) {
  const run = reply?.run;
  if (!run?.runId || run.workflow !== workflow || (id && id !== run.runId))
    throw new Error("Unexpected T3 reply");
  return { runId: run.runId, status: run.status };
}
function questions(rows, runId) {
  return rows
    .filter((q) => q.runId === runId)
    .map(({ name, askedAt, request }) => ({
      name,
      askedAt,
      title: request.title,
      choices: request.choices.map((c) =>
        typeof c === "string"
          ? { value: c, requireReason: false }
          : { value: c.value, requireReason: !!c.requireReason },
      ),
    }));
}
export function controller({ db, parent, command = t3Command }) {
  const pending = new Set();
  return async function control(body) {
    if (!body)
      return {
        enabled: !!parent,
        parentProviderInstanceId: parent || "",
        projects: parent ? projects(db) : [],
      };
    requireField(parent, "Execution is disabled.", 403);
    const { action, runId, key, workflow } = body;
    const start = action === "start";
    if (action === "lookup") {
      requireField(
        validText(key, 36) && /^[a-f0-9-]{36}$/i.test(key),
        "Invalid launch key.",
      );
      requireField(
        !pending.has("launch:" + key),
        "Still starting. Check again shortly.",
        409,
      );
      const [run] = read(
        db,
        "SELECT run_id AS runId,workflow,status FROM workflow_runs WHERE idempotency_key=? AND json_extract(input_json,'$.parentProviderInstanceId')=?",
        "studio-" + key,
        parent,
      );
      return run && workflows.has(run.workflow)
        ? { runId: run.runId, status: run.status }
        : { runId: null };
    }
    requireField(
      start ||
        (["resume", "cancel", "answer", "questions"].includes(action) &&
          validText(runId, 128) &&
          /^[a-zA-Z0-9_][\w.:-]*$/.test(runId)),
      "Invalid action or run.",
    );
    const lock = start ? "launch:" + key : "run:" + runId;
    requireField(
      !pending.has(lock),
      "Another request is in progress. Refresh the run.",
      409,
    );
    pending.add(lock);
    try {
      const cli = await command();
      if (start) {
        const input = await launchInput(body, parent, db);
        const reply = await cli(
          "start",
          workflow,
          "--key",
          "studio-" + key,
          "--input",
          JSON.stringify(input),
          "--json",
        );
        return result(reply, workflow);
      }
      // Authorize against T3's durable state, never the browser's replay cursor.
      const [row] = read(
        db,
        "SELECT workflow,status,json_extract(input_json,'$.parentProviderInstanceId') AS parent FROM workflow_runs WHERE run_id=? AND engine_tag=workflow || '@' || version",
        runId,
      );
      requireField(
        row && workflows.has(row.workflow) && row.parent === parent,
        "Choose an Hstack run with this supervising provider.",
        403,
      );
      requireField(
        active.has(row.status) &&
          (action !== "resume" || row.status === "paused"),
        "Run state changed. Check the live status.",
        409,
      );
      if (action === "cancel" || action === "resume") {
        return result(await cli(action, runId, "--json"), row.workflow, runId);
      }
      const open = questions(await cli("questions", "--json"), runId);
      if (action === "questions") return { questions: open };
      const { name, askedAt, choice, reason = "" } = body;
      const question = open.find(
        (q) => q.name === name && q.askedAt === askedAt,
      );
      const option = question?.choices.find((c) => c.value === choice);
      requireField(
        option,
        "Question or choice no longer available. Reopen the run.",
        409,
      );
      requireField(
        typeof reason === "string" &&
          reason.length <= 4000 &&
          (!option.requireReason || reason.trim()),
        "Check the required note and keep it under 4,000 characters.",
      );
      const signal = JSON.stringify(
        reason.trim() ? { choice, reason } : { choice },
      );
      const delivery = await cli(
        "signal",
        signal,
        "--run",
        runId,
        "--wait",
        name,
        "--id",
        "studio-" + digest([runId, name, askedAt]),
      );
      requireField(
        delivery === "Delivered.",
        "Delivery unconfirmed. Check the question in T3.",
        409,
      );
      return { delivered: true };
    } finally {
      pending.delete(lock);
    }
  };
}

export async function executionRequest(req, res, control, host) {
  const send = (status, data) =>
    res
      .writeHead(status, { "Content-Type": "application/json" })
      .end(JSON.stringify(data));
  try {
    const post = req.method === "POST";
    requireField(
      (post || req.method === "GET") &&
        req.headers["x-studio"] === "execution" &&
        (!post ||
          (req.headers.origin === "http://" + host &&
            req.headers["content-type"]?.split(";")[0] === "application/json")),
      "Forbidden.",
      403,
    );
    if (!post) return send(200, await control());
    const parts = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      requireField(size <= 1024 * 1024, "Request too large.", 413);
      parts.push(chunk);
    }
    let body;
    try {
      body = JSON.parse(Buffer.concat(parts).toString());
    } catch {}
    requireField(
      body && typeof body === "object" && !Array.isArray(body),
      "Expected a JSON object.",
    );
    send(200, await control(body));
  } catch (error) {
    if (error instanceof RequestError)
      return send(error.status, { error: error.message });
    // execFile errors include argv, potentially the entire brief and graph.
    send(503, {
      error:
        "T3 could not confirm the request. Check the run, CLI and installed workflows before retrying.",
    });
  }
}
