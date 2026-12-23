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
  "claude-opus-5-6",
  "gemini-4-neon",
];
export const sampleAccounts = {
  codex_1: { name: "Codex Account 1", codex: true, enabled: true },
  codex_2: { name: "Codex Account 2", codex: true, enabled: true },
  codex_3: { name: "Codex Account 3", codex: true, enabled: true },
  claudeAgent: { name: "Claude", codex: false, enabled: true },
  antigravity: { name: "Antigravity", codex: false, enabled: true },
};
// Samples stay recent, so every page has something to show. One unit is 20 seconds.
const loaded = Date.now();
function run(workflow, name, day, rows, status = "completed", failures = {}) {
  const start = loaded - (15 - day) * 86400000 + 3600000;
  const time = (n) => new Date(start + n * 20000).toISOString();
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
    ...(failures[id] && { failure: failures[id] }),
    attribution: { model: "observed", account: "turn", effort: "turn" },
    account: ["codex_1", "codex_2", "claudeAgent", "antigravity"][m],
    capacity: m < 2 ? capacity : [],
  }));
  return {
    workflow,
    id: "sample-" + day,
    title: title(workflow),
    name,
    status,
    start: time(0),
    end: steps.at(-1).end,
    steps,
  };
}
// Child agents carry the title given at delegation, as they do in T3.
const work = {
  "UI implementation": ["Build the billing screens", "Implementation"],
  "API implementation": ["Add the billing endpoints", "Implementation"],
  "Independent review": ["Review billing screens and API", "Review"],
  "UI correction": ["Fix focus and empty states", "Fix"],
  "Review recheck": ["Recheck the two billing fixes", "Recheck"],
  Implementation: ["Handle duplicate invoice rows", "Implementation"],
  Review: ["Review the importer change", "Review"],
};
export const samples = [
  liveDelivery(),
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
    ["Vote Opus R1", 131, 182, 2, "Changes requested R1 · Increase contrast."],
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
      ["Implement", 22, 44, 0, undefined, "failed"],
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
    { Implement: "Usage limit reached" },
  ),
  deliveryRounds(),
  delegation(),
];

function deliveryRounds() {
  const sample = run("task-delivery", "Billing screens and API", 11, [
    ["Start #1", 0, 18, 1],
    ["UI implementation", 5, 74, 0],
    ["API implementation", 7, 61, 1],
    ["Follow-up #2", 76, 85, 1],
    ["Independent review", 80, 108, 2, "Review requested changes"],
    ["Follow-up #3", 110, 122, 1],
    ["UI correction", 115, 159, 0],
    ["Follow-up #4", 161, 173, 1],
    ["Review recheck", 165, 185, 2, "Review passed"],
    ["Follow-up #5", 188, 204, 1, "Verification complete."],
  ]);
  return {
    ...sample,
    source: "skill",
    project: "Billing",
    threadId: "demo-Billing1",
    confidence: "inferred",
    evidence: "Sample delivery with parallel implementation and review.",
    turnCount: 5,
    steps: sample.steps.map((step, index) => {
      const turn = [1, 1, 1, 2, 2, 3, 3, 4, 4, 5][index];
      const parent = [0, 3, 5, 7, 9][turn - 1];
      return {
        ...step,
        turn,
        capacity: [],
        ...(parent !== index && named({ id: step.id, parentId: "turn" })),
        parentId: parent === index ? undefined : sample.steps[parent].id,
        continuationId:
          parent === index && index
            ? sample.steps[index === 3 ? 1 : index - 1].id
            : undefined,
      };
    }),
  };
}

function named(step) {
  if (!step.parentId || !work[step.id]) return step;
  const [name, role] = work[step.id];
  return { ...step, name, assignment: { name: role, role, topics: [] } };
}

function liveDelivery() {
  const minutes = (n) => new Date(loaded - n * 60000).toISOString();
  const agent = (id, name, role, model, start, end, extra) => ({
    id,
    name,
    label: role + " #" + id,
    parentId: "parent",
    kind: "agent",
    status: end == null ? "running" : "completed",
    start: minutes(start),
    end: end == null ? null : minutes(end),
    model: models[model],
    effort: "high",
    account: ["codex_1", "codex_2", "claudeAgent", "antigravity"][model],
    assignment: { name: role, role, topics: [] },
    attribution: { model: "observed", account: "turn", effort: "selection" },
    capacity: [],
    ...extra,
  });
  return {
    id: "sample-live",
    source: "skill",
    workflow: "task-delivery",
    title: "Task Delivery",
    name: "Offline mode for the field app",
    project: "Fieldwork",
    threadId: "demo-Fieldwork",
    confidence: "confirmed",
    evidence: "Sample delivery that is still running.",
    status: "running",
    start: minutes(52),
    end: null,
    steps: [
      {
        ...agent("parent", null, "Lead", 2, 52, null),
        label: "Parent agent",
        parentId: undefined,
        assignment: undefined,
      },
      agent(
        "1",
        "Map every screen that needs data offline",
        "Research",
        3,
        50,
        41,
      ),
      agent("2", "Design the sync and conflict states", "Design", 1, 40, 27),
      agent(
        "3",
        "Build the local store and sync queue",
        "Implementation",
        0,
        26,
        null,
      ),
      agent("4", "Build the conflict screens", "Implementation", 0, 24, null, {
        account: "codex_3",
        request: { kind: "question", since: minutes(6) },
      }),
    ],
  };
}

function delegation() {
  const sample = run("delegation", "Check the invoice importer", 10, [
    ["Parent", 0, 90, 1],
    ["Implementation", 5, 45, 0, undefined, "failed"],
    ["Review", 50, 85, 2, undefined, "interrupted"],
  ]);
  return {
    ...sample,
    source: "delegation",
    project: "Billing",
    threadId: "demo-Billing1",
    confidence: "confirmed",
    evidence: "Recorded child agents.",
    end: sample.steps[0].end,
    steps: sample.steps.map((s) =>
      named({
        ...s,
        capacity: [],
        parentId: s.id === "Parent" ? null : "Parent",
      }),
    ),
  };
}
