import { clampPosition, makeNode, parseDraft, routes } from "./workflow.js";

const prefix = "hstack.designer.v1/";
export const maxBytes = 1024 * 1024;

// Keep every imported edge addressable through its source's inspector.
export function importDraft(text) {
  if (new Blob([text]).size > maxBytes)
    throw new Error("Choose a workflow file up to 1 MB.");
  const draft = parseDraft(text);
  const types = new Map(draft.nodes.map((n) => [n.id, n.type]));
  for (const edge of draft.edges) {
    if (
      !types.has(edge.target) ||
      !routes[types.get(edge.source)]?.includes(edge.route)
    )
      throw new Error(
        "Connection " + edge.id + " has an unknown endpoint or route.",
      );
  }
  return draft;
}

export function deleteSaved(name) {
  if (confirm("Delete the saved copy of “" + name + "” from this browser?"))
    localStorage.removeItem(prefix + name);
}
export function savedNames() {
  return Object.keys(localStorage)
    .filter((key) => key.startsWith(prefix))
    .map((key) => key.slice(prefix.length))
    .sort((a, b) => a.localeCompare(b));
}

export function readDraft(name) {
  const text = localStorage.getItem(prefix + name);
  if (text === null)
    throw new Error("This draft is no longer in this browser.");
  return importDraft(text);
}

export function saveDraft(draft, previous) {
  const name = draft.name.trim();
  if (!name) throw new Error("Name the workflow before saving.");
  const text = JSON.stringify({ ...draft, name });
  const checked = importDraft(text);
  const existing = localStorage.getItem(prefix + name);
  if (
    existing !== null &&
    existing !== previous &&
    existing !== text &&
    !confirm("Replace the saved draft “" + name + "”?")
  )
    return;
  localStorage.setItem(prefix + name, text);
  return checked;
}

export function exportDraft(draft) {
  const text = JSON.stringify(draft);
  importDraft(text);
  const url = URL.createObjectURL(
    new Blob([text], { type: "application/json" }),
  );
  const link = document.createElement("a");
  link.download =
    (draft.name.trim().replace(/[^\w -]/g, "_") || "workflow") + ".hstack.json";
  link.href = url;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export function blank() {
  return {
    version: 1,
    name: "Untitled workflow",
    nodes: [makeNode("start", "start", 0, 0)],
    edges: [],
  };
}

export function addStep(draft, type, selected, point) {
  const parent =
    draft.nodes.find((n) => n.id === selected) ?? draft.nodes.at(-1);
  let x = point?.x ?? parent?.x ?? 0;
  const y = point?.y ?? (parent ? parent.y + 150 : 0);
  if (!point)
    while (
      draft.nodes.some(
        (n) => Math.abs(n.x - x) < 205 && Math.abs(n.y - y) < 110,
      )
    )
      x += 250;
  const node = makeNode(
    type,
    "n" + crypto.randomUUID(),
    clampPosition(x),
    clampPosition(y),
  );
  return { ...draft, nodes: [...draft.nodes, node] };
}

export function connectSteps(draft, source, target, route) {
  if (!source || !target || source === target)
    throw new Error("Choose a different destination.");
  const used = draft.edges.filter(
    (e) => e.source === source && e.route === route,
  );
  if (used.some((e) => e.target === target))
    throw new Error("These steps are already connected.");
  if (route !== "branch" && used.length)
    throw new Error("Remove the existing " + route + " connection first.");
  const edge = { id: "e" + crypto.randomUUID(), source, target, route };
  return { ...draft, edges: [...draft.edges, edge] };
}
