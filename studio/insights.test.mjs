import assert from "node:assert/strict";
import test from "node:test";
import { buildInsights, needsClock } from "./insights.js";

const iso = (seconds) =>
  new Date(Date.UTC(2026, 0, 1) + 1000 * seconds).toISOString();
function step(id, start, end, fields = {}) {
  return {
    id,
    label: id,
    start: start == null ? null : iso(start),
    end: end == null ? null : iso(end),
    status: "completed",
    ...fields,
  };
}

test("review loops require a visible recheck after a non-overlapping correction", () => {
  const rows = [
    step("review", 0, 2),
    step("fix-reviewed-findings", 2, 4),
    step("verify-review-fixes", 4, 6),
  ];
  const loops = (time) =>
    buildInsights(rows, { time: iso(time) }).reviews.filter(
      (row) => row.inferredLoop,
    );
  assert.equal(loops(3).length, 0);
  assert.equal(loops(4).length, 1);
  rows[1].start = iso(1);
  assert.equal(loops(6).length, 0);
});

test("places overlapping steps on separate aligned lanes and reuses released lanes", () => {
  const { timeline } = buildInsights([
    step("after", 8, 10),
    step("one", 0, 8),
    step("parallel", 2, 6),
    step("untimed", null, null),
  ]);
  assert.deepEqual(
    timeline.lanes.map((lane) =>
      lane.map(({ id, offset, width }) => [id, offset, width]),
    ),
    [
      [
        ["one", 0, 80],
        ["after", 80, 20],
      ],
      [["parallel", 20, 40]],
    ],
  );
  assert.deepEqual(
    timeline.untimed.map(({ id }) => id),
    ["untimed"],
  );
});

test("events at the same instant remain individually reachable", () => {
  const { timeline } = buildInsights([
    step("instant", 1, 1),
    step("next", 1, 2),
  ]);
  assert.equal(timeline.lanes.length, 2);
  assert.equal(timeline.lanes[0][0].duration, 0);
});

test("clips replay bars and suppresses future outcome, attribution and links", () => {
  const result = buildInsights(
    [
      step("independent-review", 3, 10, {
        status: "failed",
        summary: "Review requested changes",
        verdict: "changes-requested",
        model: "future-model",
        attribution: "turn",
      }),
      step("fix-reviewed-findings", 11, 12),
    ],
    { time: iso(5) },
  );
  const [[bar]] = result.timeline.lanes;
  assert.equal(bar.until, Date.parse(iso(5)));
  assert.equal(bar.duration, null);
  assert.equal(bar.status, "running");
  assert.equal(result.reviews.length, 1);
  assert.equal(result.reviews[0].verdict, null);
  assert.equal(result.recoveries.length, 0);
  assert.equal(result.breakdowns.Model[0].source, "unavailable");
  assert.equal(result.breakdowns.Model[0].measured, 0);
});

test("extends only open work to a live clock and keeps missing durations unknown", () => {
  const steps = [
    step("open", 0, null, { status: "running" }),
    step("terminal", 1, null, { status: "failed" }),
    step("invalid", 2, 1),
  ];
  assert.equal(needsClock(steps), true);
  assert.equal(needsClock(steps.slice(1)), false);
  const { timeline } = buildInsights(steps, {
    live: true,
    now: Date.parse(iso(5)),
  });
  const bars = timeline.lanes.flat();
  assert.equal(bars.find(({ id }) => id === "open").until, Date.parse(iso(5)));
  assert.equal(
    bars.find(({ id }) => id === "terminal").until,
    Date.parse(iso(1)),
  );
  assert.ok(bars.every(({ duration }) => duration === null));
});

test("derives review stages and recorded revisions without filling missing rounds", () => {
  const { reviews } = buildInsights([
    step("independent-review", 0, 2, {
      summary: "Review requested changes · 1 finding",
    }),
    step("fix-reviewed-findings-2", 3, 4),
    step("verify-review-fixes-2", 5, 6, { summary: "Review passed" }),
    step("vote-opus-r4", 8, 9, { summary: "Approved r4" }),
    step("vote-astra-r4", 9, null, {
      status: "running",
      parentId: "vote-opus-r4",
    }),
    step("unclassified", 10, 11, {
      label: "Review this private title",
      title: "private",
    }),
    step("verify-review-fixes-2-route", 10, 11),
  ]);
  assert.deepEqual(
    reviews.map(({ stage, verdict, revision, linked }) => [
      stage,
      verdict,
      revision,
      linked?.id,
    ]),
    [
      ["Review", "Review requested changes · 1 finding", null, undefined],
      ["Correction", null, null, undefined],
      ["Recheck", "Review passed", null, undefined],
      ["Vote", "Approved r4", "R4", undefined],
      ["Vote", null, null, "vote-opus-r4"],
    ],
  );
});

test("links failures to recorded predecessors and known fallback attempts", () => {
  const { recoveries } = buildInsights([
    step("parent", 0, 12),
    step("prepare", 0, 1),
    step("implement", 2, 4, {
      status: "failed",
      parentId: "parent",
      continuationId: "prepare",
      summary: "Account exhausted.",
    }),
    step("implement-fallback-1-route", 4, 5),
    step("implement-fallback-1", 5, 7, { status: "failed" }),
    step("implement-fallback-2", 8, 9, {
      continuationId: "implement-fallback-1",
    }),
    step("later", 10, 11, { status: "failed" }),
  ]);
  assert.deepEqual(
    recoveries.map(({ step }) => step.id),
    ["implement", "implement-fallback-1", "later"],
  );
  const links = recoveries.map(({ related }) =>
    related.map(({ step, relationship, evidence }) => [
      step.id,
      relationship,
      evidence,
    ]),
  );
  assert.deepEqual(links, [
    [
      ["parent", "Parent", "recorded"],
      ["prepare", "Previous turn", "recorded"],
      ["implement-fallback-1", "Fallback", "inferred"],
    ],
    [["implement-fallback-2", "Fallback", "recorded"]],
    [],
  ]);
});

test("leaves ambiguous or missing fallback predecessors unresolved", () => {
  const { recoveries } = buildInsights([
    step("build", 0, 2),
    step("build-retry-1", 1, 2),
    step("build-fallback-2", 3, 4),
  ]);
  assert.deepEqual(
    recoveries.find(({ step }) => step.id === "build-fallback-2").related,
    [],
  );
});

test("rolls up counts and known durations by per-field provenance", () => {
  const { breakdowns } = buildInsights(
    [
      step("build", 0, 2, {
        model: "A",
        effort: "high",
        account: "c1",
        attribution: { model: "turn", effort: "plan", account: "thread" },
      }),
      step("test", 1, 6, {
        model: "A",
        effort: "high",
        account: "c1",
        attribution: "turn",
      }),
      step("test-route", 0, 1, {
        model: "A",
        effort: "high",
        account: "c1",
        attribution: "plan",
      }),
      step("pending", 7, null, {
        model: "A",
        attribution: "plan",
        status: "running",
      }),
      step("unknown", 7, 7),
    ],
    { time: iso(8) },
  );
  const stats = (field, source) => {
    const { count, measured, duration } = breakdowns[field].find(
      (row) => row.source === source,
    );
    return [count, measured, duration];
  };
  assert.deepEqual(stats("Model", "turn"), [2, 2, 7000]);
  assert.deepEqual(stats("Model", "planned"), [2, 1, 1000]);
  assert.deepEqual(stats("Effort", "planned"), [2, 2, 3000]);
  assert.deepEqual(stats("Effort", "unavailable"), [2, 1, 0]);
  assert.deepEqual(stats("Provider account", "thread"), [1, 1, 2000]);
});

test("running steps keep their lanes when another starts at the cursor", () => {
  const steps = [step("parent", 0, 9), step("ui", 1, 7), step("api", 2, 6)];
  for (const time of [iso(2), iso(3)]) {
    assert.deepEqual(
      buildInsights(steps, { time }).timeline.lanes.map((lane) =>
        lane.map((bar) => bar.id),
      ),
      [["parent"], ["ui"], ["api"]],
    );
  }
});

test("scripted failures use the canvas predecessor without leaking future results", () => {
  const steps = [
    step("build", 0, 2),
    step("build-fallback-1", 3, 5),
    step("review", 6, 8, { status: "failed" }),
  ];
  const trace = buildInsights(steps).recoveries.find((t) => t.failed);
  assert.deepEqual(
    trace.related.map((l) => [l.step.id, l.relationship, l.evidence]),
    [["build-fallback-1", "Predecessor", "inferred"]],
  );
  assert.equal(
    buildInsights(steps, { time: iso(7) }).recoveries.some((t) => t.failed),
    false,
  );
});
