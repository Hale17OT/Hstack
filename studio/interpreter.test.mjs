import assert from "node:assert/strict";
import test from "node:test";
import { makeNode, templates, validateDraft } from "./workflow.js";
import { executionIssues } from "../workflows/shared/execution.ts";

globalThis.Schema = { String: "string", Struct: fields => fields, NullOr: s => s, Literals: values => values };
globalThis.Effect = {
  fn: f => f, gen: f => f(), promise: f => f,
  *all(branches, { concurrency }) {
    events.push({ concurrency });
    const results = [];
    const pending = branches.entries();
    async function worker() {
      for (const [index, branch] of pending) results[index] = await drive(branch);
    }
    yield Promise.all(Array.from({ length: concurrency }, worker));
    return results;
  },
};
globalThis.Option = { isNone: answer => answer == null };
let events, answers, agent, provider;
globalThis.T3 = {
  workflow: (name, config, run) => ({ name, config, run }),
  *title(title) { events.push({ title }); },
  *stop(reason) { throw Error(reason); },
  *step(name, config, effect) {
    assert.equal(typeof effect, "function"); // Never execute real account probes.
    events.push({ name, account: true });
    return provider && { instanceId: provider };
  },
  agent: {
    *try(name, options) {
      const data = JSON.parse(options.brief.split("\n\n").at(-1));
      const event = { name, ...options, ...data };
      events.push(event);
      const value = { output: "output of " + name, blocker: "" };
      if (options.returns.verdict) value.verdict = "pass";
      const result = yield agent?.(event, value);
      return result ?? { outcome: "done", value };
    },
  },
  *ask(name, options) {
    events.push({ name, ...options });
    const choice = answers.shift();
    if (choice) return { value: { choice, reason: "human feedback" } };
  },
};
const [workflow] = (await import("../workflows/studio-designer.ts")).default;

async function drive(iterator) {
  let step = iterator.next();
  while (!step.done) step = iterator.next(await step.value);
  return step.value;
}

function simulate(draft, choices = [], { respond, account = "delegate", ...overrides } = {}) {
  events = [];
  answers = [...choices];
  agent = respond;
  provider = account;
  return drive(workflow.run({
    project: "demo", task: "Check this", parentProviderInstanceId: "parent",
    draft: JSON.stringify(draft), ...overrides,
  }, { id: "test" }));
}

const simple = {
  version: 1, name: "Approval",
  nodes: ["start", "approval", "end", "end"].map((type, i) => makeNode(type, "n" + i, i, 0)),
  edges: [
    { id: "a", source: "n0", target: "n1", route: "next" },
    { id: "b", source: "n1", target: "n2", route: "approve" },
    { id: "c", source: "n1", target: "n3", route: "reject" },
  ],
};

test("start > approval > end asks once and follows the human answer", async () => {
  assert.equal(workflow.name, "studio-designer");
  assert.deepEqual(workflow.config, { version: 1, payload: {
    project: "string", task: "string", parentProviderInstanceId: "string", draft: "string",
  } });
  assert.deepEqual(validateDraft(simple), []);
  assert.deepEqual(executionIssues(simple), []);
  assert.equal((await simulate(simple, ["approve"])).end, "n2");
  assert.equal(events.length, 2);
  assert.deepEqual(events[1].choices, ["approve", "reject"]);
  assert.equal((await simulate(simple, ["reject"])).end, "n3");
  await assert.rejects(simulate(simple), /No valid answer/);
});

const [project, task, design] = templates;
const agents = () => events.filter(e => e.model);
const questions = () => events.filter(e => e.choices);
const node = (draft, id) => draft.nodes.find(n => n.id === id);
const edge = (draft, id, route) => draft.edges.find(e => e.source === id && e.route === route);

test("all templates run, using exact models, project and effort with a separate GPT account", async () => {
  for (const [draft, choices] of [[project, ["no", "yes"]], [task, ["no", "yes"]], [design, ["yes"]]]) {
    const original = structuredClone(draft);
    assert.deepEqual(executionIssues(draft), []);
    assert.equal((await simulate(draft, choices)).end, "complete");
    assert.deepEqual(draft, original);
    for (const call of agents()) {
      const step = draft.nodes.find(n => n.assignment === call.assignment);
      assert.equal(call.model.model, step.model);
      assert.equal(call.project, "demo");
      assert.equal(call.task, "Check this");
      const gpt = step.model.startsWith("gpt-");
      assert.equal(call.model.instanceId, gpt ? "delegate" : "claudeAgent");
      assert.deepEqual(call.model.options, [{ id: gpt ? "reasoningEffort" : "effort", value: step.effort }]);
    }
  }
});

test("decisions are human choices. Skipped nodes never run and reasons reach the next worker", async () => {
  const draft = structuredClone(project);
  node(draft, "question").condition = "throw Error('not evaluated')";
  assert.equal((await simulate(draft, ["yes", "reject"])).end, "blocked");
  assert.deepEqual(questions()[0].choices, ["yes", "no"]);
  assert.equal(questions()[0].title, node(draft, "question").condition);
  assert.equal(agents().length, 1);
  assert(!agents()[0].brief.includes("not evaluated"));
  await simulate(draft, ["yes", "approve", "no"]);
  assert.deepEqual(agents()[1].inputs.map(x => x.id), ["plan", "question", "clarify", "ui"]);
  assert.equal(agents()[1].inputs[0].output, "output of step-plan-v1");
  assert.equal(agents()[1].inputs[2].reason, "human feedback");
  assert(!agents().some(e => e.name.includes("design")));
  await assert.rejects(simulate(draft, ["maybe"]), /No valid answer/);
  assert.equal(agents().length, 1);
});

test("review changes carry prior work and findings, then ask again under distinct replayable names", async () => {
  const respond = ({ name }, value) => {
    if (name === "step-review-v1") Object.assign(value, { verdict: "changes", output: "Fix clipping" });
  };
  async function run() {
    assert.equal((await simulate(task, ["no", "yes", "yes"], { respond })).end, "complete");
    assert.deepEqual(agents()[3].inputs, [
      { id: "build", output: "output of step-build-v1" },
      { id: "review", output: "Fix clipping", verdict: "changes" },
    ]);
    assert.equal(agents()[4].inputs[0].output, "output of step-build-v2");
    assert.deepEqual(questions().map(e => e.name), ["step-needs-design-v1", "step-needs-review-v1", "step-needs-review-v2"]);
    const names = events.map(e => e.name).filter(Boolean);
    assert.equal(new Set(names).size, names.length);
    return names;
  }
  assert.deepEqual(await run(), await run());
});

test("correction exhaustion stops after exactly the configured number of fixes", async () => {
  await assert.rejects(simulate(project, ["no", "no"], {
    respond(event, value) {
      if (event.returns.verdict) Object.assign(value, { verdict: "changes", output: "Incomplete" });
    },
  }), /slice-review.*limit reached.*Incomplete/);
  assert.equal(agents().filter(e => e.name.startsWith("step-slice-v")).length, 3);
  assert.equal(agents().filter(e => e.returns.verdict).length, 3);
  assert(!agents().some(e => e.name.includes("mvp")));
});

test("both split regions run concurrently and join once in graph order even when the second finishes first", async () => {
  const finished = [];
  let release;
  await simulate(design, ["yes"], {
    async respond({ name }) {
      if (!name.startsWith("branch-")) return;
      if (name.startsWith("branch-0")) await new Promise(resolve => { release = resolve; });
      else release();
      finished.push(name);
    },
  });
  assert.deepEqual(events.filter(e => e.concurrency).map(e => e.concurrency), [4, 4]);
  assert.deepEqual(finished, [
    "branch-1-pitch-opus-v1", "branch-0-pitch-astra-v1",
    "branch-1-vote-opus-v1", "branch-0-vote-astra-v1",
  ]);
  const pitches = agents().filter(e => e.name.includes("pitch-"));
  assert.deepEqual(pitches[0].inputs, pitches[1].inputs);
  assert.equal(pitches[0].inputs[0].id, "inspect");
  assert(pitches.every(e => e.interactionMode === "plan"));
  const joined = agents().filter(e => e.name.includes("synthesize"));
  assert.equal(joined.length, 1);
  assert.deepEqual(joined[0].inputs.map(x => x.id), ["pitch-astra", "pitch-opus"]);
  assert.equal(questions().length, 1);
  assert.deepEqual(questions()[0].data.outputs.map(x => x.id), ["vote-astra", "vote-opus"]);
  assert.equal(agents().at(-2).inputs[1].output, "output of branch-1-vote-opus-v1");
});

test("multi-step parallel legs pass their last outputs and a failed leg cannot release the join", async () => {
  const draft = structuredClone(design);
  draft.nodes.push({ ...node(draft, "pitch-opus"), id: "extra", assignment: "Second stage" });
  edge(draft, "pitch-opus", "next").target = "extra";
  draft.edges.push({ id: "last", source: "extra", target: "synthesize", route: "next" });
  assert.deepEqual(validateDraft(draft), []);
  await simulate(draft, ["yes"]);
  assert.equal(agents().find(e => e.assignment === "Second stage").inputs[0].id, "pitch-opus");
  assert.deepEqual(agents().find(e => e.name.includes("synthesize")).inputs.map(x => x.id), ["pitch-astra", "extra"]);
  await assert.rejects(simulate(draft, [], {
    respond({ assignment }) {
      if (assignment === "Second stage") return { outcome: "failed", reason: "interrupted" };
    },
  }), /interrupted/);
  assert(!agents().some(e => e.name.includes("synthesize")));
  assert.equal(questions().length, 0);
});

test("blocked, incomplete or malformed results cannot advance a review", async () => {
  for (const [change, error] of [
    [{ blocker: "Cannot inspect" }, /Cannot inspect/],
    [{ output: " " }, /Missing output/],
    [{ verdict: "maybe" }, /invalid review/],
    [{ verdict: undefined }, /invalid review/],
  ]) {
    await assert.rejects(simulate(project, ["no", "no"], {
      respond(event, value) { if (event.returns.verdict) Object.assign(value, change); },
    }), error);
    assert(!agents().some(e => e.name.includes("mvp")));
  }
});

test("no account, reserved parent, or invalid launch information fails closed", async () => {
  for (const account of [null, "parent"]) {
    await assert.rejects(simulate(task, [], { account }), /No eligible/);
    assert.equal(agents().length, 0);
  }
  for (const overrides of [{ project: "" }, { task: " " }, { parentProviderInstanceId: "unknown" },
    { draft: "{" }, { draft: " ".repeat(1048577) }]) {
    await assert.rejects(simulate(task, [], overrides), /Provide|Malformed|Expected/);
    assert.deepEqual(events, []);
  }
});

test("ambiguous and unsupported graphs fail before titles, questions, probes or agents", async () => {
  for (const [source, edit, error] of [
    [simple, d => { d.version = 2; }, /version/],
    [simple, d => { d.nodes[0].code = "x"; }, /field/],
    [simple, d => { d.edges.pop(); }, /destination/],
    [simple, d => { d.edges[0].target = "missing"; }, /endpoint/],
    [simple, d => { d.edges[1].target = "n3"; }, /unreachable/],
    [project, d => { edge(d, "mvp", "next").target = "slice"; }, /cycle/],
    [project, d => { node(d, "release-review").limit = 11; }, /limit/],
    [project, d => { node(d, "release-review").model = "claude-fable-5-2"; }, /model/],
    [project, d => { node(d, "design").model = "claude-opus-5-5"; }, /model/],
    [project, d => { node(d, "release-review").account = "parent"; }, /account/],
    [project, d => { node(d, "design").effort = "low"; }, /effort/],
    [project, d => { edge(d, "slice-review", "changes").target = "design"; }, /required earlier/],
    [design, d => { edge(d, "review", "changes").target = "pitch-opus"; }, /parallel/],
    [design, d => { edge(d, "review", "changes").target = "inspect"; }, /parallel/],
    [design, d => { edge(d, "pitch-astra", "next").target = "complete"; }, /join/],
    [design, d => { edge(d, "pitch-astra", "next").target = "pitch-opus"; }, /join/],
    [design, d => { edge(d, "vote-astra", "next").target = "clarify"; }, /join/],
  ]) {
    const draft = structuredClone(source);
    edit(draft);
    assert.match(executionIssues(draft).join(" "), error);
    await assert.rejects(simulate(draft), error);
    assert.deepEqual(events, []);
  }
});

test("passing a review does not spend its correction budget when another review returns to earlier work", async () => {
  const draft = structuredClone(project);
  node(draft, "slice-review").limit = 1;
  edge(draft, "release-review", "changes").target = "slice";
  const result = await simulate(draft, ["no", "no"], {
    respond({ name }, value) {
      if (["step-release-review-v1", "step-slice-review-v2"].includes(name)) value.verdict = "changes";
    },
  });
  assert.equal(result.end, "complete");
  assert.equal(agents().filter(e => e.name.startsWith("step-slice-review-")).length, 3);
});

test("preflight rejects excessive total activations even with legal individual correction limits", async () => {
  const draft = structuredClone(project);
  for (let i = 0; i < 10; i++) {
    const id = "review-" + i;
    draft.nodes.push({ ...node(draft, "release-review"), id, limit: 10 });
    draft.edges.find(e => e.target === "complete").target = id;
    draft.edges.push(
      { id: "pass-" + i, source: id, target: "complete", route: "pass" },
      { id: "changes-" + i, source: id, target: "slice", route: "changes" },
    );
  }
  assert.deepEqual(validateDraft(draft), []);
  await assert.rejects(simulate(draft), /512 activations/);
  assert.deepEqual(events, []);
});

test("known aliases choose their own effort keys and accept a snapshot without layout", async () => {
  const draft = structuredClone(task);
  for (const step of draft.nodes) { delete step.x; delete step.y; }
  Object.assign(node(draft, "route"), { model: "gemini-4-neon", account: "auto" });
  Object.assign(node(draft, "design"), { model: "claude-opus-5-5", account: "antigravity" });
  node(draft, "build").effort = "low";
  await simulate(draft, ["yes", "no"]);
  assert.deepEqual(agents().map(e => e.model), [
    { instanceId: "antigravity", model: "gemini-4-neon", options: [{ id: "thought_level", value: "medium" }] },
    { instanceId: "antigravity", model: "claude-opus-5-5", options: [{ id: "thought_level", value: "high" }] },
    { instanceId: "delegate", model: "gpt-6.2-sol", options: [{ id: "reasoningEffort", value: "low" }] },
  ]);
});
