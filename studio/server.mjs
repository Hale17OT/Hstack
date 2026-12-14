import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join, extname } from "node:path";
import { readRuns } from "./source.mjs";
import {
  readCodexAccounts,
  snapshot,
} from "../workflows/shared/codex-routing.ts";

const db =
  process.env.HSTACK_DB ||
  join(
    process.env.T3CODE_HOME || join(homedir(), ".t3"),
    "userdata",
    "statev2.sqlite",
  );
const clients = new Set();
let frame = "",
  probe;
function poll() {
  if (!clients.size) return;
  let data;
  try {
    data = JSON.stringify({ runs: readRuns(db) });
  } catch {
    data = JSON.stringify({
      error:
        "Cannot read T3 history. Check the database path and schema. Retrying…",
    });
  }
  const next = "data: " + data + "\n\n";
  if (next !== frame) {
    frame = next;
    for (const res of clients) res.write(frame);
  }
}
setInterval(poll, 2000).unref();
setInterval(() => {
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
    req.method !== "GET"
  ) {
    res.writeHead(403).end();
    return;
  }
  const path = req.url.split("?")[0];
  if (path === "/events") {
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    res.write("retry: 2000\n\n");
    if (!clients.size) frame = "";
    clients.add(res);
    res.on("close", () => clients.delete(res));
    if (frame) res.write(frame);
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
