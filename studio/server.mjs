import { createServer } from "node:http";
import { statSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join, extname, dirname } from "node:path";
import { readRuns } from "./source.mjs";
import { controller, executionRequest } from "./execution.mjs";
import { isLive, threadHistoryPageSize } from "./threads.mjs";
import {
  readCodexAccounts,
  readT3Settings,
  snapshot,
} from "../workflows/shared/codex-routing.ts";

const db =
  process.env.HSTACK_DB ||
  join(
    process.env.T3CODE_HOME || join(homedir(), ".t3"),
    "userdata",
    "statev2.sqlite",
  );
const streams = new Map();
const execute = process.argv.includes("--execute");
const parent = process.env.HSTACK_PARENT;
if (
  execute &&
  (process.env.HSTACK_DB || !/^[\w][\w.-]{0,127}$/.test(parent ?? ""))
) {
  throw new Error(
    "Set HSTACK_PARENT to the supervising provider ID and unset HSTACK_DB before enabling execution.",
  );
}
const control = controller({ db, parent: execute ? parent : null });
if (execute) {
  const settings = await readT3Settings();
  if (
    !settings.workflowsEnabled ||
    !settings.providerInstances?.[parent]?.enabled
  )
    throw new Error(
      "Enable T3 Workflows and choose an enabled HSTACK_PARENT provider instance.",
    );
}
const skillCache = new Map();
const environment = await readFile(join(dirname(db), "environment-id"), "utf8")
  .then((value) => value.trim())
  .catch(() => "");
let databaseIdentity, probe;

// Display names only. Settings also hold provider paths and credentials.
let accounts = {};
async function readAccounts() {
  try {
    const { providerInstances = {} } = await readT3Settings();
    const names = {
      codex: "Codex",
      claudeAgent: "Claude",
      antigravity: "Antigravity",
    };
    accounts = Object.fromEntries(
      Object.entries(providerInstances)
        .filter(([id]) => /^[\w][\w.:-]{0,127}$/.test(id))
        .map(([id, { displayName, driver, enabled } = {}]) => [
          id,
          {
            name:
              typeof displayName === "string" &&
              /^[\p{L}\p{N}][\p{L}\p{N} ._()-]{0,39}$/u.test(displayName)
                ? displayName
                : (names[driver] ?? id),
            codex: driver === "codex",
            enabled: enabled === true,
          },
        ]),
    );
  } catch {
    // Keep the last names. Provider IDs remain usable without them.
  }
}
await readAccounts();
setInterval(readAccounts, 60000).unref();

function threadUrl(threadId) {
  return /^[\w-]+$/.test(environment) && threadId && !/^\.{1,2}$/.test(threadId)
    ? `t3code://threads/${environment}/${encodeURIComponent(threadId)}`
    : null;
}

function poll() {
  if (!streams.size) return;
  let snapshot;
  try {
    const stat = statSync(db);
    const identity = `${stat.dev}:${stat.ino}:${stat.birthtimeMs}`;
    if (identity !== databaseIdentity) {
      skillCache.clear();
      databaseIdentity = identity;
    }
    let limit = threadHistoryPageSize;
    for (const requested of streams.keys()) limit = Math.max(limit, requested);
    snapshot = readRuns(db, skillCache, limit);
    for (const run of snapshot.runs) {
      const url = threadUrl(run.threadId);
      if (url) run.threadUrl = url;
      for (const step of run.steps) {
        const childUrl = threadUrl(step.threadId);
        if (childUrl) step.threadUrl = childUrl;
      }
    }
  } catch {
    snapshot = {
      error:
        "Cannot read T3 history. Check the database path and schema. Retrying\u2026",
    };
  }
  for (const [limit, stream] of streams) {
    let data = snapshot;
    if (snapshot.runs) {
      let finished = 0;
      const runs = snapshot.runs.filter(
        (run) =>
          run.source === "workflow" || isLive(run) || ++finished <= limit,
      );
      data = {
        runs,
        hasMore: snapshot.hasMore || finished > limit,
        accounts,
        execution: execute,
      };
    }
    const next = "data: " + JSON.stringify(data) + "\n\n";
    if (next === stream.frame) continue;
    stream.frame = next;
    for (const res of stream.clients) res.write(next);
  }
}
setInterval(poll, 2000).unref();
setInterval(() => {
  for (const { clients } of streams.values())
    for (const res of clients) res.write(": ping\n\n");
}, 15000).unref();
const types = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".woff2": "font/woff2",
};
const server = createServer(async (req, res) => {
  const host = "127.0.0.1:" + server.address().port;
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'",
  );
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
  if (
    req.headers.host !== host ||
    (req.headers.origin && req.headers.origin !== "http://" + host) ||
    (req.method !== "GET" && req.url !== "/execution")
  ) {
    res.writeHead(403).end();
    return;
  }
  const path = req.url.split("?")[0];
  if (path === "/execution") return executionRequest(req, res, control, host);
  if (path === "/events") {
    const value = new URLSearchParams(req.url.slice(path.length)).get("limit");
    const limit = value === null ? threadHistoryPageSize : Number(value);
    if (
      (value !== null && !/^\d+$/.test(value)) ||
      !Number.isSafeInteger(limit) ||
      limit < threadHistoryPageSize ||
      limit % threadHistoryPageSize !== 0
    ) {
      res.writeHead(400).end();
      return;
    }
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    res.write("retry: 2000\n\n");
    const stream = streams.get(limit) ?? { clients: new Set(), frame: "" };
    streams.set(limit, stream);
    stream.clients.add(res);
    res.on("close", () => {
      stream.clients.delete(res);
      if (!stream.clients.size) streams.delete(limit);
    });
    if (stream.frame) res.write(stream.frame);
    else poll();
    return;
  }
  if (path === "/usage" && req.headers["x-studio"] === "usage") {
    try {
      probe ??= readCodexAccounts(null, null)
        .then((rows) => rows.map(snapshot))
        .finally(() => {
          probe = null;
        });
      const data = await probe;
      res
        .writeHead(200, { "Content-Type": "application/json" })
        .end(JSON.stringify(data));
    } catch {
      res.writeHead(503).end();
    }
    return;
  }
  const file = path === "/" ? "/index.html" : path;
  if (/^\/(index\.html|assets\/[\w.-]+)$/.test(file) && types[extname(file)]) {
    try {
      const body = await readFile(new URL("./dist" + file, import.meta.url));
      res.writeHead(200, { "Content-Type": types[extname(file)] }).end(body);
      return;
    } catch {}
  }
  res.writeHead(404).end();
});
server.listen(Number(process.env.PORT || 4317), "127.0.0.1", () =>
  console.log("Hstack Studio  http://127.0.0.1:" + server.address().port),
);
