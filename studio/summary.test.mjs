import assert from "node:assert/strict";
import test from "node:test";
import { attention, limitedAccounts, usage } from "./summary.js";
import { accountName, family, modelLabel, modelName } from "./models.js";
import { ago, duration } from "./format.js";

const now = Date.parse("2026-12-20T12:00:00Z");
const at = (hoursAgo) => new Date(now - hoursAgo * 3600000).toISOString();
const agent = (id, start, end, fields = {}) => ({
  id,
  label: id,
  parentId: "parent",
  kind: "agent",
  status: "completed",
  start: at(start),
  end: end == null ? null : at(end),
  model: "gpt-6.2-sol",
  account: "codex_2",
  ...fields,
});
const run = (id, steps, fields = {}) => ({
  id,
  source: "delegation",
  title: "Delegation",
  status: "completed",
  start: at(5),
  end: at(1),
  steps,
  ...fields,
});

test("models read as the names people use and keep one colour family", () => {
  assert.deepEqual(
    [
      "gpt-6.2-sol",
      "claude-opus-5-6",
      "claude-haiku-5-5",
      "gemini-4-neon-high",
      "provider/gpt-6.3-astra",
      "gpt-5.5",
      null,
    ].map((m) => [modelLabel(m), family(m)]),
    [
      ["Sol 6.2", "sol"],
      ["Opus 5.6", "opus"],
      ["Haiku 5.5", "other"],
      ["Neon 4", "neon"],
      ["Astra 6.3", "astra"],
      ["GPT-5.5", "other"],
      [null, "other"],
    ],
  );
  assert.equal(family("solaris"), "other");
  assert.equal(modelName({ kind: "agent" }), "Model not recorded");
  assert.equal(accountName("codex_4"), "Codex Account 4");
  assert.equal(accountName("x", { x: { name: "Work" } }), "Work");
});

test("durations and ages stay short at every size", () => {
  assert.deepEqual(
    [0, 400, 59000, 61000, 1500000, 7260000, 200000000, -1, NaN].map(duration),
    ["0s", "<1s", "59s", "1m 1s", "25m", "2h 1m", "2d 7h", null, null],
  );
  assert.equal(ago(at(0.5), now), "30 min ago");
  assert.equal(ago(at(30), now), "yesterday");
});

test("open requests come first and a dismissed failure stays dismissed", () => {
  const runs = [
    run("failed", [agent("a", 2, 1, { failure: "Usage limit reached" })], {
      status: "failed",
    }),
    run("old", [agent("a", 200, 199)], { status: "failed", end: at(199) }),
    run("ok", [agent("a", 2, 1, { status: "failed" })]),
    run("asking", [
      agent("a", 2, null, {
        status: "running",
        request: { kind: "question", since: at(1) },
      }),
    ]),
    run("paused", [], { source: "workflow", status: "paused", end: null }),
  ];
  const items = attention(runs, new Set(), now);
  assert.deepEqual(
    items.map((i) => [i.run.id, i.kind]),
    [
      ["asking", "request"],
      ["paused", "request"],
      ["failed", "stopped"],
    ],
  );
  assert.equal(items[2].reason, "Failed: usage limit reached");
  const rest = attention(runs, new Set(items.map((i) => i.id)), now);
  assert.deepEqual(
    rest.map((i) => i.run.id),
    ["asking", "paused"],
  );
});

test("a usage limit clears once the same account completes later work", () => {
  const limit = { status: "failed", failure: "Usage limit reached" };
  const runs = [
    run("r", [
      agent("a", 5, 4, limit),
      agent("b", 3, 2),
      agent("c", 5, 4, { ...limit, account: "codex_3" }),
      agent("d", 9, 8, { account: "codex_3" }),
    ]),
  ];
  assert.deepEqual(
    limitedAccounts(runs, now).map((a) => a.account),
    ["codex_3"],
  );
});

test("usage counts delegated agents by model, role, account and day", () => {
  const review = { assignment: { role: "Review" } };
  const result = usage(
    [
      run("r", [
        { ...agent("parent", 5, 1), parentId: undefined },
        agent("a", 4, 3, review),
        agent("b", 4, 2, { ...review, model: "gemini-4-neon-high" }),
        agent("c", 30, 29, { status: "failed", failure: "Signed out" }),
        agent("ancient", 500, 499),
      ]),
    ],
    { since: now - 7 * 86400000, now },
  );
  assert.equal(result.total, 3);
  assert.deepEqual(
    result.models.map((m) => [m.id, m.agents, m.failed, m.work, m.reason]),
    [
      ["Sol 6.2", 2, 1, 7200000, "Signed out"],
      ["Neon 4", 1, 0, 7200000, null],
    ],
  );
  assert.deepEqual(
    result.roles.map((r) => [r.role, r.counts]),
    [
      ["Review", { sol: 1, neon: 1 }],
      ["Unclassified", { sol: 1 }],
    ],
  );
  assert.equal(
    result.days.reduce((sum, d) => sum + d.total, 0),
    3,
  );
  assert.equal(result.accounts[0].agents, 3);
  assert.equal(usage([], { now }).total, 0);
});
