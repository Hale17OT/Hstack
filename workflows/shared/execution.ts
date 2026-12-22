// Installed with workflows/shared, independent of the Studio app and T3 globals.
// Accept either the v1 editor layout or a snapshot with positions removed.
const routes = {
  start: ["next"], agent: ["next"], parallel: ["branch"], decision: ["yes", "no"],
  approval: ["approve", "reject"], review: ["pass", "changes"], end: [],
};
const models = new Map([
  ["gpt-6.2-sol", "sol"],
  ["gpt-6.3-astra", "astra"],
  ["claude-opus-5-6", "opus"],
  ["claude-opus-5-5", "opus"], // Antigravity only
  ["gemini-4-neon", "neon"],
]);

const fields = (record, keys) => record && typeof record === "object" && !Array.isArray(record) &&
  Object.keys(record).every(key => keys.includes(key));
const text = (value, limit) => typeof value === "string" && value.length <= limit &&
  value.trim().length > 0 && !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value);
const safeId = value => typeof value === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(value) &&
  !["__proto__", "prototype", "constructor"].includes(value);

export function modelKey({ model, account, effort }) {
  const family = models.get(model);
  if (!family || !["low", "medium", "high"].includes(effort)) return null;
  if (family === "sol" || family === "astra") return account === "auto" ? "codex" : null;
  if (effort === "low") return null;
  const suffix = effort === "high" ? "High" : "Medium";
  if (model === "claude-opus-5-5") return account === "antigravity" ? "opusAntigravity" + suffix : null;
  if (account !== "auto" && account !== (family === "opus" ? "claudeAgent" : "antigravity")) return null;
  return family + suffix;
}

function checkNode(node) {
  if (!safeId(node?.id) || typeof node.type !== "string" || !Object.hasOwn(routes, node.type))
    return "Invalid step ID or type.";
  const allowed = ["id", "label", "type", "x", "y"];
  if (!text(node.label, 120)) return node.id + ": Invalid label.";
  if (("x" in node || "y" in node) && ![node.x, node.y].every(n => Number.isFinite(n) && Math.abs(n) <= 100000))
    return node.id + ": Invalid position.";
  if (node.type === "agent" || node.type === "review") {
    allowed.push("model", "account", "effort", "assignment");
    if (!text(node.assignment, 4000)) return node.id + ": Enter an assignment.";
    if (!modelKey(node)) return node.id + ": Unsupported model, account or effort. Use a template model with auto and medium or high effort.";
  }
  if (node.type === "review") {
    allowed.push("limit");
    if (!Number.isInteger(node.limit) || node.limit < 1 || node.limit > 10)
      return node.id + ": Correction limit must be 1 to 10.";
  }
  if (node.type === "decision") {
    allowed.push("condition");
    if (!text(node.condition, 1000)) return node.id + ": Enter a decision condition.";
  }
  if (!fields(node, allowed)) return node.id + ": Unsupported step field.";
}

const invalid = message => ({ issues: [message] });

export function prepareExecution(draft) {
  if (!fields(draft, ["version", "name", "nodes", "edges"]) || draft.version !== 1 ||
      !text(draft.name, 120) || !Array.isArray(draft.nodes) || !Array.isArray(draft.edges) ||
      draft.nodes.length > 200 || draft.edges.length > 600)
    return invalid("Expected a version 1 Studio draft with up to 200 steps and 600 connections.");

  const nodes = new Map();
  const outgoing = new Map();
  const incoming = new Map();
  for (const node of draft.nodes) {
    const problem = checkNode(node);
    if (problem) return invalid(problem);
    if (nodes.has(node.id)) return invalid("Duplicate step ID: " + node.id);
    nodes.set(node.id, node);
    outgoing.set(node.id, []);
    incoming.set(node.id, []);
  }
  const starts = draft.nodes.filter(n => n.type === "start");
  if (starts.length !== 1 || !draft.nodes.some(n => n.type === "end"))
    return invalid("Connect exactly one Start and at least one End.");
  const start = starts[0].id;
  const ids = new Set(nodes.keys());
  for (const edge of draft.edges) {
    if (!fields(edge, ["id", "source", "target", "route"]) || !safeId(edge.id) || ids.has(edge.id) ||
        !nodes.has(edge.source) || !nodes.has(edge.target) || edge.source === edge.target ||
        edge.target === start || !routes[nodes.get(edge.source).type].includes(edge.route))
      return invalid("Invalid or duplicate connection, endpoint or route.");
    ids.add(edge.id);
    outgoing.get(edge.source).push(edge);
    if (edge.route !== "changes") incoming.get(edge.target).push(edge.source);
  }
  for (const { id, type } of draft.nodes) {
    const edges = outgoing.get(id);
    if (type === "parallel") {
      if (edges.length < 2 || new Set(edges.map(e => e.target)).size !== edges.length)
        return invalid(id + ": Connect at least two distinct parallel branches.");
    } else if (routes[type].some(route => edges.filter(e => e.route === route).length !== 1)) {
      return invalid(id + ": Connect exactly one destination per route.");
    }
  }

  // Ignore correction edges when checking that every forward path terminates.
  const active = new Set();
  const visited = new Set();
  function visit(id) {
    if (active.has(id)) return false;
    if (visited.has(id)) return true;
    visited.add(id);
    active.add(id);
    for (const edge of outgoing.get(id)) {
      if (edge.route !== "changes" && !visit(edge.target)) return false;
    }
    active.delete(id);
    return true;
  }
  if (!visit(start) || visited.size !== nodes.size)
    return invalid("Remove forward cycles and unreachable steps.");

  const next = (id, route) => outgoing.get(id).find(edge => edge.route === route).target;
  const splits = new Map();
  const branchSteps = new Set();
  for (const { id, type } of draft.nodes) {
    if (type !== "parallel") continue;
    // Each leg is a nonempty chain of independent, read-only agents.
    // The first shared node must be the same for every leg, with no outside entry.
    const branches = [];
    let join;
    for (const { target } of outgoing.get(id)) {
      const branch = [];
      let current = target;
      while (incoming.get(current).length === 1 && nodes.get(current).type === "agent") {
        branch.push(current);
        branchSteps.add(current);
        current = next(current, "next");
      }
      if (!branch.length || (join && join !== current) || incoming.get(current).length !== outgoing.get(id).length)
        return invalid(id + ": Parallel branches must be separate agent chains with one shared join.");
      join = current;
      branches.push(branch);
    }
    splits.set(id, { branches, join });
  }

  // A correction must return to work actually performed on every way into
  // the review. Do not re-enter a branch or replay a split on a correction.
  let bound = nodes.size;
  for (const { id, type, limit } of draft.nodes) {
    if (type !== "review") continue;
    const target = next(id, "changes");
    const region = new Set([id]);
    for (const step of region) {
      if (step === target) continue;
      if (step === start || splits.has(step) || branchSteps.has(step))
        return invalid(id + ": Changes must return to a required earlier agent without crossing a parallel boundary.");
      for (const parent of incoming.get(step)) region.add(parent);
    }
    if (nodes.get(target).type !== "agent" || branchSteps.has(target))
      return invalid(id + ": Changes must return to a sequential agent.");
    bound += limit * region.size;
  }
  if (bound > 512) return invalid("Reduce correction limits or steps to stay within 512 activations.");
  return { issues: [], start, nodes, next, splits };
}

export function executionIssues(draft) {
  return prepareExecution(draft).issues;
}
