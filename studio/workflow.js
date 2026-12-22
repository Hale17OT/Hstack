export const routes = Object.freeze({
  start: Object.freeze(["next"]),
  agent: Object.freeze(["next"]),
  parallel: Object.freeze(["branch"]),
  decision: Object.freeze(["yes", "no"]),
  review: Object.freeze(["pass", "changes"]),
  approval: Object.freeze(["approve", "reject"]),
  end: Object.freeze([]),
});

export const positionLimit = 100_000;
export const clampPosition = value => Math.max(-positionLimit, Math.min(positionLimit, value));
const limits = {
  json: 1024 * 1024,
  nodes: 200,
  edges: 600,
  id: 64,
  position: positionLimit,
  name: 120,
  label: 120,
  model: 120,
  account: 120,
  effort: 16,
  assignment: 4_000,
  condition: 1_000,
  route: 16,
};
const agentTypes = new Set(["agent", "review"]);
const efforts = new Set(["low", "medium", "high"]);
const reservedIds = new Set(["__proto__", "prototype", "constructor"]);
const forbiddenControls = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/;

export function makeNode(type, id, x, y) {
  if (!Object.hasOwn(routes, type)) throw new Error(`Unknown step type: ${type}.`);
  const node = { id, type, label: type[0].toUpperCase() + type.slice(1), x, y };
  if (agentTypes.has(type)) Object.assign(node, { assignment: "", model: "", effort: "medium", account: "auto" });
  if (type === "decision") node.condition = "";
  if (type === "review") node.limit = 2;
  return node;
}

function reject(message, nodeId) {
  const error = new Error(message);
  if (nodeId !== undefined) error.nodeId = nodeId;
  throw error;
}

function checkRecord(value, required, optional, path, nodeId) {
  if (!value || (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null)) {
    reject(`${path} must be an object.`, nodeId);
  }
  for (const key of Object.keys(value)) {
    if (!required.includes(key) && !optional.includes(key)) reject(`${path} has an unsupported field ${JSON.stringify(key)}.`, nodeId);
  }
  for (const key of required) {
    if (!Object.hasOwn(value, key)) reject(`${path}.${key} is required.`, nodeId);
  }
}

function checkText(value, max, path, nodeId) {
  if (typeof value !== "string" || value.length > max || forbiddenControls.test(value)) {
    reject(`${path} must be text of at most ${max} characters without unsupported control characters.`, nodeId);
  }
}

function checkId(value, path) {
  if (typeof value !== "string" || !value.length || value.length > limits.id || /[^A-Za-z0-9_-]/.test(value) || reservedIds.has(value)) {
    reject(`${path} must be a safe ID of 1 to ${limits.id} letters, digits, underscores or hyphens.`);
  }
}

function checkStructure(draft) {
  checkRecord(draft, ["version", "name", "nodes", "edges"], [], "Draft");
  if (draft.version !== 1) reject("Unsupported draft version. Expected version 1.");
  checkText(draft.name, limits.name, "Draft name");
  for (const key of ["nodes", "edges"]) {
    if (!Array.isArray(draft[key]) || draft[key].length > limits[key]) {
      reject(`Draft ${key} must be an array with at most ${limits[key]} entries.`);
    }
  }

  const ids = new Set();
  const addId = (id, path, nodeId) => {
    checkId(id, `${path}.id`);
    if (ids.has(id)) reject(`Duplicate ID "${id}".`, nodeId);
    ids.add(id);
  };
  const nodeText = ["model", "assignment", "condition", "effort", "account"];
  for (const [index, node] of draft.nodes.entries()) {
    const path = `Node ${index + 1}`;
    checkRecord(node, ["id", "type", "label", "x", "y"], [...nodeText, "limit"], path);
    addId(node.id, path, node.id);
    if (typeof node.type !== "string" || !Object.hasOwn(routes, node.type)) reject(`${path} has an unknown step type.`, node.id);
    checkText(node.label, limits.label, `${path}.label`, node.id);
    for (const key of ["x", "y"]) {
      if (!Number.isFinite(node[key]) || Math.abs(node[key]) > limits.position) {
        reject(`${path}.${key} must be a finite number between -${limits.position} and ${limits.position}.`, node.id);
      }
    }
    for (const key of nodeText) {
      if (Object.hasOwn(node, key)) checkText(node[key], limits[key], `${path}.${key}`, node.id);
    }
    if (Object.hasOwn(node, "limit") && !Number.isFinite(node.limit)) reject(`${path}.limit must be a finite number.`, node.id);
  }
  for (const [index, edge] of draft.edges.entries()) {
    const path = `Edge ${index + 1}`;
    checkRecord(edge, ["id", "source", "target", "route"], [], path);
    checkId(edge.source, `${path}.source`);
    checkId(edge.target, `${path}.target`);
    addId(edge.id, path, edge.source);
    checkText(edge.route, limits.route, `${path}.route`, edge.source);
  }
}

export function parseDraft(text) {
  if (typeof text !== "string") reject("Draft import must be JSON text.");
  if (text.length > limits.json) reject(`Draft JSON exceeds ${limits.json} characters.`);
  let draft;
  try {
    draft = JSON.parse(text);
  } catch {
    reject("Draft import contains malformed JSON.");
  }
  checkStructure(draft);
  return draft;
}

function reachable(initial, graph) {
  const visited = new Set(initial);
  const pending = [...initial];
  while (pending.length) {
    for (const id of graph.get(pending.pop())) {
      if (visited.has(id)) continue;
      visited.add(id);
      pending.push(id);
    }
  }
  return visited;
}

function checkForwardCycles(graph, issue) {
  const active = new Set();
  const visited = new Set();
  function visit(id) {
    if (visited.has(id)) return;
    visited.add(id);
    active.add(id);
    for (const target of graph.get(id)) {
      if (active.has(target)) issue("This connection creates a cycle. Use a bounded Changes return for a review correction.", id);
      else visit(target);
    }
    active.delete(id);
  }
  for (const id of graph.keys()) visit(id);
}

export function validateDraft(draft) {
  try {
    checkStructure(draft);
  } catch (error) {
    return [error.nodeId === undefined ? { message: error.message } : { nodeId: error.nodeId, message: error.message }];
  }

  const issues = [];
  const issue = (message, nodeId) => issues.push(nodeId === undefined ? { message } : { nodeId, message });
  const { nodes, edges } = draft;
  const byId = new Map(nodes.map(node => [node.id, node]));
  const starts = nodes.filter(node => node.type === "start");
  const ends = nodes.filter(node => node.type === "end").map(node => node.id);
  const forward = new Map(nodes.map(node => [node.id, []]));
  const reverse = new Map(nodes.map(node => [node.id, []]));
  const outgoing = new Map(nodes.map(node => [node.id, []]));
  const corrections = [];

  if (!draft.name.trim()) issue("Enter a workflow name.");
  if (starts.length !== 1) issue("Add exactly one Start step.");
  if (!ends.length) issue("Add at least one End step.");

  for (const edge of edges) {
    const { source, target, route } = edge;
    const from = byId.get(source);
    const to = byId.get(target);
    // Count assigned routes separately from traversable graph edges.
    if (from && routes[from.type].includes(route)) outgoing.get(source).push(edge);
    if (!from || !to) {
      issue(`Connection "${edge.id}" references a missing ${!from ? "source" : "destination"} step.`, from?.id ?? to?.id);
    } else if (!routes[from.type].includes(route)) {
      issue(`Route "${route}" is unavailable for a ${from.type} step.`, source);
    } else if (source === target || to.type === "start") {
      issue(source === target ? "A step cannot connect to itself." : "Start cannot have incoming connections.", source);
    } else {
      if (from.type === "review" && route === "changes") corrections.push(edge);
      else {
        forward.get(source).push(target);
        reverse.get(target).push(source);
      }
    }
  }

  for (const node of nodes) {
    const { id, type } = node;
    if (!node.label.trim()) issue("Enter a step label.", id);
    if (agentTypes.has(type)) {
      for (const field of ["assignment", "model", "account"]) {
        if (!node[field]?.trim()) issue(`Choose or enter the step's ${field}.`, id);
      }
      if (!efforts.has(node.effort)) issue("Choose low, medium or high effort.", id);
    }
    if (type === "decision" && !node.condition?.trim()) issue("Describe the decision condition.", id);
    if (type === "review" && (!Number.isInteger(node.limit) || node.limit < 1 || node.limit > 10)) {
      issue("Set the review correction limit to a whole number from 1 to 10.", id);
    }

    const connections = outgoing.get(id);
    if (type === "parallel") {
      const destinations = new Set(connections.map(edge => edge.target));
      if (destinations.size < 2) issue("Connect at least two distinct parallel branch destinations.", id);
      if (destinations.size < connections.length) issue("Connect each parallel branch destination only once.", id);
    } else {
      for (const route of routes[type]) {
        if (connections.filter(edge => edge.route === route).length !== 1) issue(`Connect exactly one "${route}" route.`, id);
      }
    }
  }

  checkForwardCycles(forward, issue);
  for (const { source, target } of corrections) {
    if (!reachable([source], reverse).has(target)) issue("Changes must return to an ancestor through the forward workflow.", source);
  }

  if (starts.length === 1) {
    const fromStart = reachable([starts[0].id], forward);
    if (ends.length && !ends.some(id => fromStart.has(id))) issue("Connect Start to at least one End step.", starts[0].id);
    for (const { id } of nodes) {
      if (!fromStart.has(id)) issue("This step is unreachable from Start.", id);
    }
  }
  if (ends.length) {
    const toEnd = reachable(ends, reverse);
    for (const { id } of nodes) {
      if (!toEnd.has(id)) issue("This step has no forward path to an End step.", id);
    }
  }
  return issues;
}

const sol = "gpt-6.2-sol";
const astra = "gpt-6.3-astra";
const opus = "claude-opus-5-6";

function agent(assignment, model = sol, effort = "medium") {
  return { assignment, model, effort };
}

function review(assignment, model = astra) {
  return { ...agent(assignment, model, "high"), limit: 2 };
}

function template(name, steps, connections) {
  const nodes = steps.map(([type, id, label, column, row, config]) => ({
    ...makeNode(type, id, column * 250, row * 150), label, ...config,
  }));
  const edges = connections.map(([source, target, route = "next"], index) => ({
    id: `edge-${index + 1}`, source, target, route,
  }));
  return { version: 1, name, nodes, edges };
}

export const templates = [
  template("Project Delivery", [
    ["start", "start", "Start", 0, 0],
    ["agent", "plan", "Requirements and technical plan", 0, 1, agent("Write requirements and a technical plan with acceptance criteria, architecture, and a verification strategy.")],
    ["decision", "question", "Clarification needed?", 0, 2, { condition: "Is a requirements decision blocking implementation?" }],
    ["approval", "clarify", "Clarify requirements", -1, 3],
    ["end", "blocked", "Requirements blocked", -2, 4],
    ["decision", "ui", "Visual design needed?", 0, 4, { condition: "Does the plan require a visual interface?" }],
    ["agent", "design", "Design primary journeys", 1, 5, agent("Produce inspectable design artifacts for the primary journeys, with responsive states and acceptance criteria.", opus, "high")],
    ["agent", "slice", "Build or correct core slice", 0, 6, agent("Build and verify the representative end-to-end slice. On return, correct the slice review findings.")],
    ["review", "slice-review", "Review core slice", 0, 7, review("Independently inspect the running slice, architecture, and interfaces against the plan.")],
    ["agent", "mvp", "Complete or correct MVP", 0, 8, agent("Complete the MVP from the accepted slice and verify each journey. On return, correct release review findings.")],
    ["review", "release-review", "Review release", 0, 9, review("Verify the completed product against acceptance criteria and inspect the runnable handoff.")],
    ["end", "complete", "Project ready", 0, 10],
  ], [
    ["start", "plan"], ["plan", "question"], ["question", "clarify", "yes"], ["question", "ui", "no"],
    ["clarify", "ui", "approve"], ["clarify", "blocked", "reject"], ["ui", "design", "yes"], ["ui", "slice", "no"],
    ["design", "slice"], ["slice", "slice-review"], ["slice-review", "mvp", "pass"], ["slice-review", "slice", "changes"],
    ["mvp", "release-review"], ["release-review", "complete", "pass"], ["release-review", "mvp", "changes"],
  ]),
  template("Task Delivery", [
    ["start", "start", "Start", 0, 0],
    ["agent", "route", "Inspect and route task", 0, 1, agent("Inspect the relevant code and baseline. Classify scope, risk, visual impact, and acceptance criteria.")],
    ["decision", "needs-design", "Design input needed?", 0, 2, { condition: "Does the task change visual design or require a creative prototype?" }],
    ["agent", "design", "Shape UI change", -1, 3, agent("Inspect the nearest rendered flow and describe the change, responsive states, and interaction.", opus, "high")],
    ["agent", "build", "Implement and verify", 0, 4, agent("Implement the scoped task and exercise the real entry point. On return, resolve review findings and verify the fixes.")],
    ["decision", "needs-review", "Independent review needed?", 0, 5, { condition: "Does the task involve substantial scope, visual design, exceptional complexity, or material risk?" }],
    ["review", "review", "Review task implementation", 1, 6, review("Independently check the implementation, observed behavior, and any corrections against the acceptance criteria.")],
    ["end", "complete", "Task ready", 0, 7],
  ], [
    ["start", "route"], ["route", "needs-design"], ["needs-design", "design", "yes"], ["needs-design", "build", "no"],
    ["design", "build"], ["build", "needs-review"], ["needs-review", "review", "yes"], ["needs-review", "complete", "no"],
    ["review", "complete", "pass"], ["review", "build", "changes"],
  ]),
  template("Design Studio", [
    ["start", "start", "Start", 0, 0],
    ["agent", "inspect", "Inspect canvas target", 0, 1, agent("Confirm the editable target, stable IDs, baseline renders, and acceptance criteria.", astra, "high")],
    ["parallel", "pitches", "Develop independent pitches", 0, 2],
    ["agent", "pitch-astra", "Astra design pitch", -1, 3, agent("Propose the layout, responsive behavior, and signature interaction from the baseline.", astra, "high")],
    ["agent", "pitch-opus", "Opus design pitch", 1, 3, agent("Propose a distinct art direction with product priorities and edge cases.", opus, "high")],
    ["agent", "synthesize", "Synthesize direction", 0, 4, agent("Compare both pitches and produce one buildable specification for review.", astra, "high")],
    ["parallel", "votes", "Collect independent votes", 0, 5],
    ["agent", "vote-astra", "Astra specification vote", -1, 6, agent("Review the exact specification and record whether it satisfies each requirement.", astra, "high")],
    ["agent", "vote-opus", "Opus specification vote", 1, 6, agent("Review the same specification and identify objections that require resolution.", opus, "high")],
    ["decision", "consensus", "Direction approved?", 0, 7, { condition: "Did both reviewers unconditionally approve the same revision?" }],
    ["approval", "clarify", "Resolve direction", 1, 8],
    ["end", "blocked", "Direction unresolved", 2, 9],
    ["agent", "canvas", "Write or correct canvas", 0, 9, agent("Create editable frames in the approved target. On return, fix review findings on the same frame roots and export fresh renders.", astra, "high")],
    ["review", "review", "Inspect rendered design", 0, 10, review("Independently inspect the actual design and renders against the approved direction. Cite evidence by frame and state.", opus)],
    ["end", "complete", "Design ready", 0, 11],
  ], [
    ["start", "inspect"], ["inspect", "pitches"], ["pitches", "pitch-astra", "branch"], ["pitches", "pitch-opus", "branch"],
    ["pitch-astra", "synthesize"], ["pitch-opus", "synthesize"], ["synthesize", "votes"], ["votes", "vote-astra", "branch"],
    ["votes", "vote-opus", "branch"], ["vote-astra", "consensus"], ["vote-opus", "consensus"],
    ["consensus", "canvas", "yes"], ["consensus", "clarify", "no"], ["clarify", "canvas", "approve"],
    ["clarify", "blocked", "reject"], ["canvas", "review"], ["review", "complete", "pass"], ["review", "canvas", "changes"],
  ]),
];
