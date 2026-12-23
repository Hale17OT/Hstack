import assert from "node:assert/strict";
import test from "node:test";
import { buildTracks, miniature, timeScale } from "./tracks.js";

const base = Date.UTC(2026, 0, 1);
const iso = (seconds) => new Date(base + 1000 * seconds).toISOString();
const step = (id, start, end, fields = {}) => ({
  id,
  label: id,
  start: start == null ? null : iso(start),
  end: end == null ? null : iso(end),
  status: "completed",
  ...fields,
});
const bar = (tracks, id) => tracks.rows.find((r) => r.step.id === id).bar;

test("continuous work uses the full width in proportion", () => {
  const tracks = buildTracks([
    step("one", 0, 8),
    step("two", 2, 6),
    step("three", 8, 10),
  ]);
  assert.deepEqual(
    ["one", "two", "three"].map((id) => {
      const { left, width } = bar(tracks, id);
      return [Math.round(left), Math.round(width)];
    }),
    [
      [0, 80],
      [20, 40],
      [80, 20],
    ],
  );
  assert.equal(tracks.scale.gaps.length, 0);
});

test("long idle periods collapse to a break and keep their real length", () => {
  const hour = 3600;
  const tracks = buildTracks([
    step("before", 0, 600),
    step("after", 10 * hour, 10 * hour + 600),
  ]);
  assert.equal(tracks.scale.gaps.length, 1);
  assert.equal(tracks.scale.gaps[0].ms, (10 * hour - 600) * 1000);
  assert.ok(Math.abs(bar(tracks, "before").width - 48) < 0.01);
  assert.ok(Math.abs(bar(tracks, "after").width - 48) < 0.01);
  assert.ok(bar(tracks, "after").left > bar(tracks, "before").width);
  const many = timeScale(
    Array.from({ length: 60 }, (_, i) => [i * 1e8, i * 1e8 + 1000]),
  );
  assert.ok(Math.abs(many.segments.at(-1).to - 100) < 0.001);
  assert.ok(many.segments.every((s) => s.to > s.from));
});

test("rows nest agents under their turn in start order and keep untimed steps", () => {
  const { rows } = buildTracks([
    step("turn", 0, 9),
    step("late", 5, 6, { parentId: "turn" }),
    step("early", 1, 2, { parentId: "turn" }),
    step("untimed", null, null, { parentId: "turn" }),
    step("orphan", 3, 4, { parentId: "pruned" }),
  ]);
  assert.deepEqual(
    rows.map((r) => [r.step.id, r.depth, !!r.bar]),
    [
      ["turn", 0, true],
      ["early", 1, true],
      ["late", 1, true],
      ["untimed", 1, false],
      ["orphan", 0, true],
    ],
  );
});

test("only running work extends to the clock and instants stay finite", () => {
  const until = base + 5000;
  const tracks = buildTracks(
    [
      step("open", 0, null, { status: "running" }),
      step("lost", 1, null, { status: "failed" }),
      step("reversed", 2, 1),
    ],
    until,
  );
  assert.equal(bar(tracks, "open").ms, 5000);
  assert.equal(bar(tracks, "open").open, true);
  assert.equal(bar(tracks, "lost").ms, 0);
  assert.equal(bar(tracks, "reversed").ms, 0);
  const instant = buildTracks([step("only", 1, 1)]);
  assert.deepEqual(
    [bar(instant, "only").left, bar(instant, "only").width],
    [0, 0],
  );
  assert.equal(buildTracks([]).rows.length, 0);
});

test("a miniature shows delegated work in at most four lanes", () => {
  const steps = [
    step("turn", 0, 100),
    ...Array.from({ length: 6 }, (_, i) =>
      step("agent" + i, i, 50 + i, { parentId: "turn" }),
    ),
    step("next", 90, 100, { parentId: "turn" }),
  ];
  const marks = miniature(steps);
  assert.equal(marks.length, 7);
  assert.ok(marks.every((m) => m.lane < 4 && m.left + m.width <= 100.001));
  assert.equal(marks.at(-1).lane, 0);
});
