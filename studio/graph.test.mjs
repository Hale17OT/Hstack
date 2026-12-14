import test from "node:test";
import assert from "node:assert/strict";
import { graphModel, cardHeight, rowHeight, cardWidth } from "./graphModel.js";
import { bounds, fanout, follow, viewport } from "./graphLayout.js";
import { at, milestones } from "./timeline.js";

const turn = [
  { id: "start", label: "Start #1", turn: 1 },
  { id: "a", label: "Build", parentId: "start", turn: 1 },
  { id: "b", label: "Retry", parentId: "start", turn: 1, status: "failed" },
  { id: "resume", label: "Resume #2", turn: 2, continuationId: "a" },
  { id: "c", label: "Test", parentId: "resume", turn: 2 },
].map((step) => ({ status: "completed", ...step }));

function script(rows) {
  const time = (n) => new Date(n * 1000).toISOString();
  return rows.map(([label, start, end]) => ({
    id: label,
    label,
    start: time(start),
    end: time(end),
    status: "completed",
  }));
}
const parallel = script([
  ["Plan", 0, 4],
  ["Design", 5, 8],
  ["Analysis", 6, 9],
  ["Build", 10, 15],
  ["Fix", 16, 18],
  ["Verify", 19, 20],
]);

test("focus follows ancestors and descendants, without including siblings", () => {
  const graph = graphModel(turn, { focusId: "a" });
  assert.deepEqual([...graph.focus], ["a", "start", "resume", "c"]);
  assert.deepEqual(
    graph.groups.filter((g) => g.dim).map((g) => g.id),
    ["b"],
  );
  assert.deepEqual(
    graph.edges.filter((e) => e.dim).map((e) => e.kind),
    ["delegation"],
  );
  assert.equal(
    graph.edges.find((e) => e.target === "resume").kind,
    "continuation",
  );
  assert.equal(graphModel(turn, { focusId: "absent" }).focus, null);
});

test("collapse preserves recorded continuations and nested owners across replay", () => {
  const folded = new Set(["start", "resume"]);
  const closed = graphModel(turn, { folded });
  assert.equal(closed.groups.length, 2);
  assert.equal(closed.groups[0].status, "failed");
  assert.equal(closed.owners.get("c"), "resume");
  assert.equal(closed.edges[0].kind, "continuation");
  assert.equal(closed.edges[0].source, "start");
  assert.equal(closed.edges[0].target, "resume");
  const child = graphModel(turn, { folded: new Set(["a"]) });
  assert.equal(child.groups[1].canFold, false);
  assert.equal(child.groups.length, turn.length);
  assert.deepEqual([...closed.ancestors("c")], ["c", "resume", "a", "start"]);
  folded.delete("start");
  assert.equal(graphModel(turn, { folded }).owners.get("c"), "resume");
  const prefix = graphModel(turn.slice(0, 2), { folded: new Set(["start"]) });
  assert.equal(prefix.groups[0].members.length, 2);
  assert.equal(prefix.groups[0].status, "completed");
});

test("recorded stages keep turn membership and project only boundary links", () => {
  const graph = graphModel(turn, {
    grouped: true,
    opened: new Set(["resume"]),
  });
  assert.deepEqual(
    graph.groups.map((g) => g.members.map((s) => s.id)),
    [
      ["start", "a", "b"],
      ["resume", "c"],
    ],
  );
  assert.deepEqual(
    graph.groups.map((g) => g.height),
    [cardHeight, cardHeight + 2 * rowHeight],
  );
  assert.deepEqual(
    graph.edges.map((e) => [e.source, e.target, e.kind]),
    [["start", "resume", "continuation"]],
  );
  assert.equal(graphModel(turn.slice(1, 3), { grouped: true }).edges.length, 0);
});

test("inferred groups deduplicate parallel joins, keep corrections and separate recurring phases", () => {
  const graph = graphModel(parallel, { grouped: true });
  assert.deepEqual(
    graph.groups[0].members.map((s) => s.id),
    ["Plan", "Design", "Analysis"],
  );
  assert.deepEqual(
    graph.edges.map((e) => [e.source, e.target, e.kind]),
    [
      ["Plan", "Build", "order"],
      ["Build", "Fix", "correction"],
      ["Fix", "Verify", "order"],
    ],
  );
  const repeat = script([
    ["Review", 1, 2],
    ["Build", 3, 4],
    ["Review again", 5, 6],
    ["Unknown", 7, 8],
  ]);
  assert.equal(graphModel(repeat, { grouped: true }).groups.length, 4);
});

test("a replay group cannot reveal a future status or outcome", () => {
  const steps = script([
    ["Build", 0, 2],
    ["Build fallback", 3, 4],
  ]);
  Object.assign(steps[1], { status: "failed", summary: "late result" });
  const events = milestones({ steps });
  const graph = graphModel(at(events, 3), {
    grouped: true,
    opened: new Set(["Build"]),
  });
  assert.equal(graph.groups[0].status, "running");
  assert.equal(graph.groups[0].members[1].summary, undefined);
  assert.equal(
    graphModel(at(events, 4), { grouped: true }).groups[0].status,
    "failed",
  );
});

test("readable fanout keeps a child visible on phones, explicit Fit includes every sibling", () => {
  const nodes = fanout(Array.from({ length: 19 }, (_, i) => String(i)));
  const layout = { nodes, fan: true, bounds: bounds(nodes) };
  for (const width of [390, 742]) {
    const visible = (view) => (n) =>
      view.x + n.x * view.zoom >= 0 &&
      view.x + (n.x + cardWidth) * view.zoom <= width;
    const start = viewport(layout, width, 390);
    assert.equal(start.zoom, 0.75);
    assert.ok(visible(start)(nodes[0]));
    assert.ok(nodes.slice(1).some(visible(start)));
    assert.ok(nodes.every(visible(viewport(layout, width, 390, true))));
    assert.deepEqual(follow(start, nodes[0], width, 390), start);
    assert.ok(visible(follow(start, nodes.at(-1), width, 390))(nodes.at(-1)));
  }
});
