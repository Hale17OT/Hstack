import { modelLabel, family } from "./models.js";

export const liveStates = new Set([
  "running",
  "starting",
  "preparing",
  "waiting",
  "pending",
  "queued",
]);
export const isLive = (item) => liveStates.has(item.status);
export const isFailure = (item) =>
  ["failed", "interrupted"].includes(item.status);

export const runName = (run) => run.name || run.title || run.id;
export function stepName(step) {
  if (step.name) return step.name;
  if (step.turn && !step.parentId)
    return (
      "Turn " + step.turn + (/^Resume/.test(step.label) ? ", resumed" : "")
    );
  return step.label === "Parent agent" ? "Main agent" : step.label;
}

// Main turns wait for their children, so their time is not work time.
export function agentsOf(run) {
  if (run.source === "skill" || run.source === "delegation")
    return run.steps.filter((s) => s.parentId);
  return run.steps.filter((s) => s.kind === "agent" || !s.kind);
}

const day = 86400000;

export function attention(runs, dismissed, now) {
  const items = [];
  for (const run of runs) {
    for (const step of run.steps) {
      if (!step.request) continue;
      items.push({
        id: run.id + "/" + step.id + "/" + step.request.since,
        run,
        step,
        kind: "request",
        since: step.request.since,
        reason: {
          question: "Waiting for your answer",
          approval: "Waiting for your approval",
          "sign-in": "Waiting for you to sign in",
        }[step.request.kind],
      });
    }
    if (run.source === "workflow" && ["paused", "waiting"].includes(run.status))
      items.push({
        id: run.id + "/" + run.status,
        run,
        kind: "request",
        since: run.steps.at(-1)?.start ?? run.start,
        reason:
          run.status === "paused"
            ? "Paused on a step that did not finish"
            : "Waiting for your decision",
      });
    const ended = Date.parse(run.end);
    const id = run.id + "/" + run.status + "/" + run.end;
    // An interruption is a choice someone made. Only failures need attention.
    if (
      run.status === "failed" &&
      now - ended < 3 * day &&
      !dismissed.has(id)
    ) {
      const cause = run.steps.findLast((s) => s.failure)?.failure;
      items.push({
        id,
        run,
        kind: "stopped",
        since: run.end,
        reason:
          "Failed" +
          (cause ? ": " + cause.charAt(0).toLowerCase() + cause.slice(1) : ""),
      });
    }
  }
  return items.sort(
    (a, b) =>
      Number(b.kind === "request") - Number(a.kind === "request") ||
      (Date.parse(b.since) || 0) - (Date.parse(a.since) || 0),
  );
}

// The latest limit per account, unless later work there succeeded.
export function limitedAccounts(runs, now) {
  const latest = new Map();
  for (const step of runs.flatMap((run) => run.steps)) {
    const end = Date.parse(step.end);
    if (!step.account || !Number.isFinite(end)) continue;
    const limited = step.failure === "Usage limit reached";
    if (!limited && step.status !== "completed") continue;
    if (end > (latest.get(step.account)?.end ?? 0))
      latest.set(step.account, { account: step.account, end, limited });
  }
  return [...latest.values()]
    .filter((a) => a.limited && now - a.end < 7 * day)
    .sort((a, b) => b.end - a.end);
}

function median(values) {
  if (!values.length) return null;
  const sorted = values.toSorted((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
}

function tally(agents, key) {
  const groups = new Map();
  for (const agent of agents) {
    const id = key(agent);
    if (id == null) continue;
    const group = groups.get(id) ?? {
      id,
      model: agent.model,
      agents: 0,
      failed: 0,
      times: [],
      reasons: new Map(),
      last: 0,
    };
    group.agents++;
    group.last = Math.max(group.last, Date.parse(agent.start) || 0);
    if (isFailure(agent)) {
      group.failed++;
      if (agent.failure)
        group.reasons.set(
          agent.failure,
          (group.reasons.get(agent.failure) ?? 0) + 1,
        );
    }
    const time = Date.parse(agent.end) - Date.parse(agent.start);
    if (time >= 0) group.times.push(time);
    groups.set(id, group);
  }
  return [...groups.values()]
    .map(({ times, reasons, ...group }) => ({
      ...group,
      work: times.reduce((a, b) => a + b, 0),
      median: median(times),
      reason:
        [...reasons].sort((a, b) => b[1] - a[1]).map(([name]) => name)[0] ??
        null,
    }))
    .sort((a, b) => b.agents - a.agents || a.id.localeCompare(b.id));
}

export function usage(runs, { since = 0, now }) {
  const agents = runs
    .flatMap(agentsOf)
    .filter((s) => Date.parse(s.start) >= since);
  const starts = agents.map((s) => Date.parse(s.start));
  const first = new Date(Math.max(since, Math.min(now, ...starts)));
  first.setHours(0, 0, 0, 0);
  const days = [];
  for (const d = first; d.getTime() <= now; d.setDate(d.getDate() + 1))
    days.push({ time: d.getTime(), total: 0, counts: {} });
  const roles = new Map();
  for (const agent of agents) {
    const key = family(agent.model);
    const time = Date.parse(agent.start);
    const bucket = days.findLast((d) => d.time <= time);
    if (bucket) {
      bucket.total++;
      bucket.counts[key] = (bucket.counts[key] ?? 0) + 1;
    }
    const role = agent.assignment?.role ?? "Unclassified";
    if (!roles.has(role)) roles.set(role, { role, total: 0, counts: {} });
    const row = roles.get(role);
    row.total++;
    row.counts[key] = (row.counts[key] ?? 0) + 1;
  }
  return {
    total: agents.length,
    days,
    roles: [...roles.values()].sort(
      (a, b) =>
        Number(a.role === "Unclassified") - Number(b.role === "Unclassified") ||
        b.total - a.total,
    ),
    models: tally(agents, (a) => modelLabel(a.model) ?? "Model not recorded"),
    accounts: tally(agents, (a) => a.account),
  };
}
