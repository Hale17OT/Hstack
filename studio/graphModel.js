import { links } from "./timeline.js";

export const cardWidth = 218;
export const cardHeight = 84;
export const rowHeight = 44;

function reachable(start, map) {
  const seen = new Set([start]);
  for (const id of seen) {
    for (const next of map.get(id) || []) seen.add(next);
  }
  return seen;
}

function stageName(step) {
  const name = step.label.toLowerCase().replace(/[-_]/g, " ");
  if (/review|verdict|vote|revision|correct|fix|rework/.test(name))
    return "Review & revisions";
  if (/verify|verification|test|check|validation/.test(name))
    return "Verification";
  if (/implement|build|prototype|develop/.test(name)) return "Implementation";
  if (/design|concept|analysis|plan|research|inspect|scope/.test(name))
    return "Planning & design";
  if (/route|routing|select|capacity/.test(name)) return "Routing";
  return "Other steps";
}

// Keep repeated phases separate. A review after a build must not point back
// into an earlier review, and child turns only belong to their recorded parent.
function stages(steps, recorded, byId) {
  const groups = new Map();
  let previous;
  for (const step of steps) {
    const parent = byId.get(step.parentId) || step;
    const label = recorded ? parent.label : stageName(step);
    const id = recorded
      ? parent.id
      : previous?.label === label
        ? previous.id
        : step.id;
    const group = groups.get(id) || { id, label, members: [] };
    group.members.push(step);
    groups.set(id, group);
    previous = group;
  }
  return [...groups.values()];
}

function branches(steps, folded, incoming, outgoing, recorded) {
  const owners = new Map();
  // A join shared with another visible branch must remain inspectable.
  for (const step of steps) {
    if (!folded.has(step.id) || owners.has(step.id)) continue;
    const pending = new Set([step.id]);
    for (const id of pending) {
      for (const child of outgoing.get(id)) {
        if (
          child !== step.id &&
          incoming
            .get(child)
            .every((p) => p === step.id || owners.get(p) === step.id)
        ) {
          owners.set(child, step.id);
          pending.add(child);
        }
      }
    }
  }
  const groups = new Map();
  for (const step of steps) {
    const id = owners.get(step.id) ?? step.id;
    if (!groups.has(id)) groups.set(id, { id, members: [] });
    groups.get(id).members.push(step);
  }
  return [...groups.values()].map((group) => {
    const next = outgoing.get(group.id);
    return {
      ...group,
      canFold:
        (recorded || next.length > 1) &&
        next.some((id) => incoming.get(id).length === 1),
    };
  });
}

export function groupStatus(members) {
  for (const status of ["failed", "running", "interrupted", "paused"]) {
    if (members.some((s) => s.status === status)) return status;
  }
  return (
    members.find((s) => !["completed", "done"].includes(s.status))?.status ??
    "completed"
  );
}

export function graphModel(
  steps,
  { grouped, folded = new Set(), opened = new Set(), focusId } = {},
) {
  const recorded = steps.some((s) => s.parentId || s.turn || s.continuationId);
  const byId = new Map(steps.map((s) => [s.id, s]));
  const pairs = links(steps);
  const incoming = new Map(steps.map((s) => [s.id, []]));
  const outgoing = new Map(steps.map((s) => [s.id, []]));
  for (const [a, b] of pairs) {
    incoming.get(b).push(a);
    outgoing.get(a).push(b);
  }
  // Continuations belong to the execution path, never to a delegation subtree.
  const children = recorded
    ? new Map(
        steps.map((s) => [
          s.id,
          outgoing.get(s.id).filter((id) => byId.get(id).parentId === s.id),
        ]),
      )
    : outgoing;
  const ancestors = (id) => reachable(id, incoming);
  const focus = byId.has(focusId)
    ? new Set([...ancestors(focusId), ...reachable(focusId, outgoing)])
    : null;
  const groups = grouped
    ? stages(steps, recorded, byId)
    : branches(steps, folded, incoming, children, recorded);
  const owners = new Map();
  for (const group of groups) {
    for (const step of group.members) owners.set(step.id, group.id);
    group.step = byId.get(group.id);
    group.open = grouped
      ? opened.has(group.id)
      : !group.canFold || !folded.has(group.id);
    group.status = groupStatus(group.members);
    group.dim = !!focus && !group.members.some((s) => focus.has(s.id));
    group.height =
      cardHeight +
      (grouped && group.open ? group.members.length * rowHeight : 0);
  }

  const edges = new Map();
  for (const [a, b] of pairs) {
    const source = owners.get(a);
    const target = owners.get(b);
    if (source === target) continue;
    const step = byId.get(b);
    const kind = step.parentId
      ? "delegation"
      : step.continuationId
        ? "continuation"
        : /fix|fallback|retry|revision|correction/i.test(step.label)
          ? "correction"
          : "order";
    const id = JSON.stringify([source, target]);
    const edge = edges.get(id) || { id, source, target, kind, dim: true };
    if (!focus || (focus.has(a) && focus.has(b))) edge.dim = false;
    if (kind === "correction" || kind === "continuation") edge.kind = kind;
    edges.set(id, edge);
  }
  return {
    groups,
    owners,
    edges: [...edges.values()],
    focus,
    recorded,
    ancestors,
  };
}
