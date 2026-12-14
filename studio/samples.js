import { title } from "./timeline";
const capacity = [
  [82, 64],
  [39, 72],
  [0, 47],
].map(([fiveHourRemaining, weeklyRemaining], i) => ({
  instanceId: "codex_" + (i + 1),
  fiveHourRemaining,
  weeklyRemaining,
}));
const models = [
  "gpt-6.2-sol",
  "gpt-6.3-astra",
  "claude-opus-5-5",
  "gemini-4-neon",
];
function run(workflow, name, day, rows, status = "completed") {
  const time = (n) => new Date(Date.UTC(2026, 10, day, 10, 0, n)).toISOString();
  const steps = rows.map(([id, a, b, m, summary, state = "completed"]) => ({
    id,
    label: title(id),
    start: time(a),
    end: b == null ? null : time(b),
    status: state,
    summary,
    model: models[m],
    effort: m === 1 ? "high" : "medium",
    kind: "agent",
    account: ["codex_1", "codex_2", "claudeAgent", "antigravity"][m],
    capacity: m < 2 ? capacity : [],
  }));
  return {
    workflow,
    id: "sample-" + day,
    title: name,
    status,
    start: time(0),
    end: steps.at(-1).end,
    steps,
  };
}
export const samples = [
  run("project-delivery", "Customer portal redesign", 14, [
    ["Technical plan", 0, 54, 0, "Requirements and architecture recorded."],
    [
      "Interface design",
      56,
      128,
      2,
      "Responsive states and navigation defined.",
    ],
    [
      "System analysis",
      57,
      110,
      3,
      "Traced dependencies across three services.",
    ],
    [
      "Build prototype",
      130,
      260,
      1,
      "Integrated the account and billing screens.",
    ],
    [
      "Independent review",
      261,
      320,
      2,
      "Changes requested · Keyboard focus is lost after closing the billing dialog.",
    ],
    [
      "Fix focus return",
      321,
      365,
      0,
      "Restored focus to the invoking control.",
    ],
    [
      "Verify changes",
      366,
      428,
      2,
      "Passed · Desktop and mobile journeys verified.",
    ],
  ]),
  run("design-studio", "Atlas identity system", 13, [
    ["Inspect canvas", 0, 36, 1, "Confirmed access to the destination."],
    ["Astra concept", 40, 98, 1, "Explored a typographic direction."],
    ["Opus concept", 41, 95, 2, "Explored a modular direction."],
    ["Vote Astra R1", 100, 130, 1, "Approved R1"],
    ["Vote Opus R1", 131, 182, 2, "Revision requested · Increase contrast."],
    ["Vote Astra R2", 190, 210, 1, "Approved R2"],
    ["Vote Opus R2", 211, 224, 2, "Approved R2"],
    ["Canvas implementation", 225, 320, 1, "Frames created."],
    ["Rendered review", 321, 382, 2, "Passed"],
  ]),
  run(
    "task-delivery",
    "Export invoices as PDF",
    12,
    [
      ["Plan", 0, 20, 0, "Plan recorded."],
      ["Implement", 22, 44, 0, "Account exhausted.", "failed"],
      [
        "Implement fallback 1",
        45,
        112,
        1,
        "Switched to another eligible account.",
      ],
      ["Review", 113, 162, 2, "Export failed for empty invoices.", "failed"],
    ],
    "failed",
  ),
  threadRun("skill", 11),
  threadRun("delegation", 10),
];

function threadRun(source, day) {
  const skill = source === "skill";
  const sample = run(
    skill ? "task-delivery" : source,
    skill ? "Task Delivery" : "Direct delegation",
    day,
    [
      ["Parent", 0, 90, 1],
      ["Implementation", 5, 45, 0, undefined, skill ? "completed" : "failed"],
      ["Review", 50, 85, 2, undefined, skill ? "completed" : "interrupted"],
    ],
  );
  return {
    ...sample,
    source,
    project: "Billing",
    threadId: "demo-Billing1",
    confidence: skill ? "inferred" : "confirmed",
    evidence: skill
      ? "Skill request with recorded delegation."
      : "Recorded child agents.",
    end: sample.steps[0].end,
    steps: sample.steps.map((s) => ({
      ...s,
      capacity: [],
      parentId: s.id === "Parent" ? null : "Parent",
    })),
  };
}
