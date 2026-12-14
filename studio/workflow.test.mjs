import test from "node:test";
import assert from "node:assert/strict";
import { makeNode, parseDraft, routes, templates, validateDraft } from "./workflow.js";

const blank = () => ({ version: 1, name: "Draft", nodes: [], edges: [] });
const node = (type, id = type) => makeNode(type, id, 0, 0);
const edge = (source, target, route = "next") => ({ id: `${source}-${route}-${target}`, source, target, route });
const graph = (nodes, edges) => ({ ...blank(), nodes, edges });
const echo = draft => parseDraft(JSON.stringify(draft));
const task = () => structuredClone(templates[1]);

function hasIssue(draft, nodeId, pattern) {
  const issues = validateDraft(draft);
  assert.ok(issues.some(issue => issue.nodeId === nodeId && pattern.test(issue.message)), JSON.stringify(issues));
}

test("each node type has the expected routes and editable defaults", () => {
  assert.deepEqual(routes, {
    start: ["next"], agent: ["next"], parallel: ["branch"], decision: ["yes", "no"],
    review: ["pass", "changes"], approval: ["approve", "reject"], end: [],
  });
  const review = makeNode("review", "review-1", 250, 150);
  assert.deepEqual(review, {
    id: "review-1", type: "review", label: "Review", x: 250, y: 150,
    assignment: "", model: "", effort: "medium", account: "auto", limit: 2,
  });
  assert.equal(node("decision").condition, "");
  assert.throws(() => node("constructor"), /unknown step type/i);
});

test("structurally sound incomplete drafts round trip without normalization", () => {
  const draft = graph([node("start"), node("agent")], [edge("start", "missing")]);
  draft.name = "";
  draft.nodes[1].assignment = "First line\n  Second line";
  draft.nodes[1].x = -17.5;
  delete draft.nodes[1].model;
  assert.deepEqual(echo(draft), draft);
  hasIssue(draft, undefined, /workflow name/);
  hasIssue(draft, undefined, /End step/);
  hasIssue(draft, "agent", /model/);
  hasIssue(draft, "start", /missing destination/);
  assert.deepEqual(echo(blank()), blank());
});

test("imports reject malformed JSON, unsafe records and out-of-range data", () => {
  const cases = [
    ["{oops", /malformed JSON/],
    ["null", /must be an object/],
    ["[]", /must be an object/],
    [JSON.stringify({ ...blank(), version: 2 }), /unsupported draft version/i],
    [JSON.stringify({ ...blank(), extra: true }), /unsupported field "extra"/],
    ['{"version":1,"name":"Draft","nodes":[],"edges":[],"__proto__":{}}', /unsupported field "__proto__"/],
    [JSON.stringify(graph([node("start", "constructor")], [])), /safe ID/],
    [JSON.stringify(graph([node("start", "a\n")], [])), /safe ID/],
    [JSON.stringify(graph([node("start", "a".repeat(65))], [])), /safe ID/],
    [JSON.stringify(graph([node("start"), node("start")], [])), /duplicate ID/i],
    [JSON.stringify(graph([node("start"), node("end")], [{ ...edge("start", "end"), id: "start" }])), /duplicate ID/i],
    [JSON.stringify(graph([node("start"), node("end")], [edge("start", "end"), edge("start", "end")])), /duplicate ID/i],
    [JSON.stringify(graph([{ ...node("start"), x: 100_001 }], [])), /finite number/],
    [JSON.stringify(graph([node("start")], [])).replace('"x":0', '"x":1e999'), /finite number/],
    [JSON.stringify(graph([{ ...node("start"), label: "x\u0000" }], [])), /control characters/],
    [JSON.stringify(graph([{ ...node("start"), type: "constructor" }], [])), /unknown step type/],
    [JSON.stringify(graph([{ ...node("review"), limit: "2" }], [])), /limit must be a finite number/],
    [JSON.stringify(graph([{ ...node("agent"), assignment: "x".repeat(4001) }], [])), /at most 4000/],
    [JSON.stringify(graph(Array(201).fill(null), [])), /at most 200 entries/],
    [JSON.stringify(graph([], Array(601).fill(null))), /at most 600 entries/],
    [" ".repeat(1024 * 1024 + 1), /exceeds 1048576/],
  ];
  for (const [input, expected] of cases) assert.throws(() => parseDraft(input), expected);
  assert.throws(() => parseDraft(blank()), /must be JSON text/);
  hasIssue(null, undefined, /must be an object/);
});

test("configured routes, conditions, efforts and outcomes are validated", () => {
  const draft = task();
  const [start, route, decision] = draft.nodes;
  Object.assign(route, { effort: "maximum", account: "", model: "", assignment: " " });
  decision.condition = "";
  draft.edges[0].route = "pass";
  draft.edges.push(edge("needs-design", "route", "yes"));
  assert.deepEqual(echo(draft), draft);
  for (const field of [/effort/, /account/, /model/, /assignment/]) hasIssue(draft, route.id, field);
  hasIssue(draft, decision.id, /condition/);
  hasIssue(draft, decision.id, /exactly one "yes"/);
  hasIssue(draft, start.id, /unavailable/);
  hasIssue(draft, start.id, /exactly one "next"/);
});

test("parallel branches require distinct destinations", () => {
  const draft = graph([node("start"), node("parallel"), node("end")], [
    edge("start", "parallel"), edge("parallel", "end", "branch"),
    { ...edge("parallel", "end", "branch"), id: "duplicate-destination" },
  ]);
  hasIssue(draft, "parallel", /at least two distinct/);
  hasIssue(draft, "parallel", /only once/);
  draft.nodes.push(node("end", "end-2"));
  draft.edges[2].target = "end-2";
  assert.deepEqual(validateDraft(draft), []);
});

test("only review changes to a forward ancestor allow a bounded cycle", () => {
  const draft = task();
  const review = draft.nodes.find(step => step.type === "review");
  const changes = draft.edges.find(connection => connection.route === "changes");
  for (const limit of [undefined, 0, 1.5, 11]) {
    delete review.limit;
    if (limit !== undefined) review.limit = limit;
    hasIssue(draft, "review", /whole number from 1 to 10/);
  }
  for (const limit of [1, 10]) {
    review.limit = limit;
    assert.deepEqual(validateDraft(draft), []);
  }
  changes.target = "complete";
  hasIssue(draft, "review", /ancestor/);
  changes.target = "review";
  hasIssue(draft, "review", /connect to itself/);
  changes.target = "start";
  hasIssue(draft, "review", /Start cannot have incoming/);
  assert.ok(!validateDraft(draft).some(issue => issue.nodeId === "review" && issue.message.includes('exactly one "changes"')));
  changes.target = "build";
  draft.edges.find(connection => connection.route === "pass").target = "build";
  hasIssue(draft, "review", /creates a cycle/);
});

test("start, end and reachability checks use the forward graph", () => {
  const draft = task();
  draft.nodes.push(node("start", "other-start"));
  hasIssue(draft, undefined, /exactly one Start/);
  draft.nodes.pop();
  draft.nodes.push(node("end", "other-end"));
  hasIssue(draft, "other-end", /unreachable/);
  draft.edges.find(connection => connection.route === "yes" && connection.source === "needs-review").target = "complete";
  hasIssue(draft, "review", /unreachable/);
  draft.edges = draft.edges.filter(connection => connection.target !== "complete");
  hasIssue(draft, "start", /at least one End/);
  hasIssue(draft, "build", /no forward path/);
});

test("templates round trip as valid independent drafts, on a clear vertical grid", () => {
  assert.deepEqual(templates.map(draft => draft.name), ["Project Delivery", "Task Delivery", "Design Studio"]);
  assert.ok(templates.some(draft => draft.nodes.some(step => step.type === "parallel")));
  for (const draft of templates) {
    const copy = echo(draft);
    assert.deepEqual(copy, draft);
    assert.deepEqual(validateDraft(copy), []);
    assert.ok(copy.edges.some(connection => connection.route === "changes"));
    copy.nodes[0].label = "Editable copy";
    assert.equal(draft.nodes[0].label, "Start");

    for (const { x, y } of draft.nodes) {
      assert.equal(x % 250 || 0, 0);
      assert.equal(y % 150, 0);
    }
    assert.equal(new Set(draft.nodes.map(({ x, y }) => `${x},${y}`)).size, draft.nodes.length);

    // Card centers form straight paths, including when testing the correction returns.
    for (const connection of draft.edges) {
      const source = draft.nodes.find(step => step.id === connection.source);
      const target = draft.nodes.find(step => step.id === connection.target);
      const [top, bottom] = source.y < target.y ? [source, target] : [target, source];
      assert.ok(top.y < bottom.y);
      if (connection.route !== "changes") assert.equal(top, source);
      for (const card of draft.nodes) {
        if (card === top || card === bottom) continue;
        const entryY = Math.max(top.y, card.y - 38);
        const exitY = Math.min(bottom.y, card.y + 38);
        if (entryY > exitY) continue;
        const xAt = y => top.x + (bottom.x - top.x) * (y - top.y) / (bottom.y - top.y);
        const [left, right] = [xAt(entryY), xAt(exitY)].sort((a, b) => a - b);
        assert.ok(right < card.x - 92 || left > card.x + 92, `${draft.name}: ${connection.id} intersects ${card.id}`);
      }
    }
  }
});
