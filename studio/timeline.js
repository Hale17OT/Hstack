export const title = (text) =>
  text.replace(/[-_]/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
export function milestones(run) {
  return run.steps
    .flatMap((step) => [
      { step, time: step.start, done: false },
      ...(step.end ? [{ step, time: step.end, done: true }] : []),
    ])
    .sort((a, b) => Date.parse(a.time) - Date.parse(b.time));
}
export function at(events, count) {
  const state = new Map();
  for (const { step, done } of events.slice(0, count)) {
    state.set(
      step.id,
      done || (!step.end && count >= events.length)
        ? step
        : {
            id: step.id,
            parentId: step.parentId,
            continuationId: step.continuationId,
            turn: step.turn,
            label: step.label,
            name: step.name,
            threadId: step.threadId,
            threadUrl: step.threadUrl,
            assignment: step.assignment,
            kind: step.kind,
            start: step.start,
            model: step.model,
            effort: step.effort,
            account: step.account,
            attribution: step.attribution,
            status: "running",
          },
    );
  }
  return [...state.values()];
}
export function replayPosition(events, anchor, runId) {
  if (!anchor || anchor.run !== runId) return null;
  const index = events.findIndex(
    (e) => e.step.id === anchor.id && e.done === anchor.done,
  );
  if (index >= 0) return index + 1;
  // A pruned milestone must not advance a paused replay to the final outcome.
  return Math.max(
    1,
    events.findLastIndex((e) => Date.parse(e.time) < Date.parse(anchor.time)) +
      1,
  );
}
// Connect each start to the latest completed frontier. Overlapping intervals
// share a predecessor, then converge at the next sequential step.
export function links(steps) {
  if (steps.some((s) => s.parentId || s.turn || s.continuationId)) {
    const visible = new Set(steps.map((s) => s.id));
    return steps
      .filter((s) => visible.has(s.parentId ?? s.continuationId))
      .map((s) => [s.parentId ?? s.continuationId, s.id]);
  }
  const edges = [];
  let frontier = [];
  for (const step of steps) {
    const prior = frontier.filter(
      (s) => s.end && Date.parse(s.end) <= Date.parse(step.start),
    );
    const lastStart = Math.max(...prior.map((s) => Date.parse(s.start)));
    for (const s of prior)
      if (Date.parse(s.end) > lastStart || s === prior.at(-1))
        edges.push([s.id, step.id]);
    frontier.push(step);
  }
  return edges;
}
