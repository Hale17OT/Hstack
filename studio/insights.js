import { links } from "./timeline.js";

const running = new Set([
  "running",
  "starting",
  "preparing",
  "waiting",
  "pending",
  "queued",
]);
const failures = new Set([
  "failed",
  "interrupted",
  "cancelled",
  "canceled",
  "timed-out",
  "rolled_back",
]);

function timestamp(value) {
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

export function needsClock(steps) {
  return steps.some(
    (step) =>
      !step.end && running.has(step.status) && timestamp(step.start) !== null,
  );
}

function frame(steps, time, live) {
  const cutoff = live ? null : timestamp(time);
  return steps
    .flatMap((step, index) => {
      const start = timestamp(step.start);
      const end = timestamp(step.end);
      if (cutoff !== null && start !== null && start > cutoff) return [];
      const resultHidden = cutoff !== null && end !== null && end > cutoff;
      return [
        {
          id: step.id,
          label: step.label || "Step",
          parentId: step.parentId,
          continuationId: step.continuationId,
          role: step.assignment?.role,
          status: resultHidden ? "running" : step.status || "unknown",
          summary: resultHidden ? null : step.summary,
          verdict: resultHidden ? null : step.verdict,
          revision: resultHidden ? null : step.revision,
          attempts: resultHidden ? null : step.attempts,
          attribution: resultHidden ? null : step.attribution,
          model: resultHidden ? null : step.model,
          effort: resultHidden ? null : step.effort,
          account: resultHidden ? null : step.account,
          index,
          start,
          end:
            resultHidden || start === null || end === null || end < start
              ? null
              : end,
          ongoing: resultHidden || (!step.end && running.has(step.status)),
        },
      ];
    })
    .sort(
      (a, b) =>
        (a.start ?? Infinity) - (b.start ?? Infinity) || a.index - b.index,
    );
}

function intervals(rows, time, live, now) {
  const ends = [];
  const bars = [];
  const untimed = [];
  const cutoff = live ? now : timestamp(time);
  let right = null;
  for (const row of rows) {
    if (row.start === null) {
      untimed.push(row);
      continue;
    }
    const until =
      row.end ??
      (row.ongoing && cutoff !== null
        ? Math.max(row.start, cutoff)
        : row.start);
    let lane = ends.findIndex(
      ({ end, start }) => end <= row.start && start < row.start,
    );
    if (lane === -1) lane = ends.length;
    ends[lane] = { start: row.start, end: row.ongoing ? Infinity : until };
    right = Math.max(right ?? until, until);
    bars.push({
      ...row,
      lane,
      until,
      duration: row.end === null ? null : row.end - row.start,
    });
  }
  const origin = bars[0]?.start ?? null;
  const span =
    origin === null
      ? 0
      : Math.max(right, live ? right : (cutoff ?? right)) - origin;
  const lanes = ends.map(() => []);
  for (const bar of bars) {
    lanes[bar.lane].push({
      ...bar,
      offset: span ? (100 * (bar.start - origin)) / span : 0,
      width: span ? (100 * (bar.until - bar.start)) / span : 0,
    });
  }
  return { lanes, origin, span, untimed };
}

const helperStep = /-(?:route|codex-account|check-account)$/;

function stepName(id) {
  return String(id).toLowerCase().replace(/ +/g, "-");
}

function attemptOf(row) {
  const name = stepName(row.id);
  if (helperStep.test(name)) return null;
  const suffix = /^(.*?)-(fallback|retry)(?:-(\d+))?$/.exec(name);
  return suffix
    ? { family: suffix[1], kind: suffix[2] }
    : { family: name, kind: null };
}

const roles = {
  Review: "Review",
  Fix: "Correction",
  Recheck: "Recheck",
};

function reviewStage(row) {
  const name = attemptOf(row)?.family;
  if (!name) return null;
  for (const [pattern, stage] of [
    [
      /^(?:slice-)?independent-review$|^review$|^rendered-review$|^inspect-render-0(?:-opus)?$/,
      "Review",
    ],
    [
      /^(?:slice-)?fix-reviewed-findings(?:-\d+)?$|^fix-focus-return$|^ui-correction$|^canvas-[1-9]\d*(?:-opus)?$/,
      "Correction",
    ],
    [
      /^(?:slice-)?verify-review-fixes(?:-\d+)?$|^verify-changes$|^review-recheck$|^inspect-render-[1-9]\d*(?:-opus)?$/,
      "Recheck",
    ],
    [/^synthesize-r\d+(?:-opus)?$/, "Proposal"],
    [/^vote-(?:astra|fable|opus)-r?\d+$/, "Vote"],
  ]) {
    if (pattern.test(name)) return stage;
  }
  if (roles[row.role]) return roles[row.role];
  if (typeof row.verdict === "string" || recordedDecision(row)) return "Review";
  return null;
}

function recordedDecision(row) {
  const verdict = {
    pass: "Passed",
    "changes-requested": "Changes requested",
    blocked: "Blocked",
  }[row.verdict];
  if (verdict) return verdict;
  // Older rows store a normalized decision summary instead of dedicated fields.
  if (
    /^(?:(?:Rendered )?review (?:passed|requested changes|requires changes|blocked)|Vote blocked|Passed|Approved|Changes requested)\b/i.test(
      row.summary ?? "",
    )
  ) {
    return row.summary;
  }
  return null;
}

function recordedRevision(row) {
  const revision = [
    row.revision,
    /\b(?:Approved|Changes requested)\s+(r\d{1,6})\b/i.exec(
      row.summary ?? "",
    )?.[1],
  ].find((value) => /^r\d{1,6}$/i.test(value));
  return revision?.toUpperCase() ?? null;
}

function reviewTrace(rows) {
  const byId = new Map(rows.map((row) => [row.id, row]));
  const trace = rows.flatMap((row) => {
    const stage = reviewStage(row);
    if (!stage) return [];
    const linked = byId.get(row.continuationId) ?? byId.get(row.parentId);
    return [
      {
        ...row,
        stage,
        linked,
        verdict: recordedDecision(row),
        revision: recordedRevision(row),
      },
    ];
  });
  // Chronological patterns are evidence of a possible loop, never causality.
  for (let i = 2; i < trace.length; i++) {
    const [review, fix, next] = trace.slice(i - 2, i + 1);
    if (
      ["Review", "Recheck"].includes(review.stage) &&
      fix.stage === "Correction" &&
      ["Review", "Recheck"].includes(next.stage) &&
      review.end != null &&
      fix.start != null &&
      review.end <= fix.start &&
      fix.end != null &&
      next.start != null &&
      fix.end <= next.start
    )
      next.inferredLoop = true;
  }
  return trace;
}

function recoveryTrace(rows, steps) {
  const byId = new Map(rows.map((row) => [row.id, row]));
  const traces = new Map(
    rows
      .filter((row) => failures.has(row.status))
      .map((row) => [row.id, { step: row, related: [] }]),
  );
  const recovered = new Set();
  const add = (trace, step, relationship, evidence) => {
    if (
      step &&
      step.id !== trace.step.id &&
      !trace.related.some((link) => link.step.id === step.id)
    ) {
      trace.related.push({ step, relationship, evidence });
    }
  };
  if (
    traces.size &&
    !steps.some((s) => s.parentId || s.turn || s.continuationId)
  ) {
    const visible = steps
      .filter((s) => byId.has(s.id) && byId.get(s.id).start !== null)
      .map((s) => (byId.get(s.id).end === null ? { ...s, end: null } : s));
    for (const [from, to] of links(visible)) {
      if (traces.has(to))
        add(traces.get(to), byId.get(from), "Predecessor", "inferred");
    }
  }
  const attempts = rows
    .map((row) => ({ row, attempt: attemptOf(row) }))
    .filter(({ attempt }) => attempt);
  for (const trace of traces.values()) {
    const { step } = trace;
    add(trace, byId.get(step.parentId), "Parent", "recorded");
    add(trace, byId.get(step.continuationId), "Previous turn", "recorded");
  }
  for (const { row, attempt } of attempts) {
    if (!attempt.kind) continue;
    const relationship = attempt.kind === "retry" ? "Retry" : "Fallback";
    const previous = byId.get(row.continuationId);
    if (previous && traces.has(previous.id)) {
      add(traces.get(previous.id), row, relationship, "recorded");
      recovered.add(row.id);
      continue;
    }
    const possible = attempts.filter(
      ({ row: other, attempt: detail }) =>
        other.id !== row.id &&
        detail.family === attempt.family &&
        other.end !== null &&
        row.start !== null &&
        other.end <= row.start,
    );
    const latestEnd = possible.reduce(
      (latest, entry) => Math.max(latest, entry.row.end),
      -Infinity,
    );
    const nearest = possible.filter((entry) => entry.row.end === latestEnd);
    const predecessor = nearest.length === 1 ? nearest[0].row : null;
    if (predecessor && traces.has(predecessor.id)) {
      add(traces.get(predecessor.id), row, relationship, "inferred");
      recovered.add(row.id);
    } else {
      if (!traces.has(row.id)) traces.set(row.id, { step: row, related: [] });
      add(traces.get(row.id), predecessor, "Predecessor", "inferred");
    }
  }
  for (const row of rows) {
    const trace = traces.get(row.continuationId);
    if (trace) add(trace, row, "Next turn", "recorded");
  }
  return rows.flatMap((row) => {
    const trace = traces.get(row.id);
    if (!trace || (recovered.has(row.id) && !failures.has(row.status)))
      return [];
    return [
      {
        ...trace,
        failed: failures.has(row.status),
        attempt: attemptOf(row)?.kind,
      },
    ];
  });
}

function provenance(row, field) {
  const source =
    typeof row.attribution === "object" && row.attribution !== null
      ? row.attribution[field]
      : row.attribution;
  if (source === "planned" || source === "plan") return "planned";
  if (["observed", "turn", "selection", "thread"].includes(source))
    return source;
  return helperStep.test(stepName(row.id)) ? "planned" : "unverified";
}

function breakdown(rows, field) {
  const groups = new Map();
  for (const row of rows) {
    const value =
      typeof row[field] === "string" && row[field].trim() ? row[field] : null;
    const source = value === null ? "unavailable" : provenance(row, field);
    const key = JSON.stringify([source, value]);
    if (!groups.has(key))
      groups.set(key, {
        key,
        source,
        value,
        count: 0,
        measured: 0,
        duration: 0,
      });
    const bucket = groups.get(key);
    bucket.count++;
    if (row.start !== null && row.end !== null) {
      bucket.measured++;
      bucket.duration += row.end - row.start;
    }
  }
  return [...groups.values()].sort(
    (a, b) => b.count - a.count || a.key.localeCompare(b.key),
  );
}

export function buildInsights(steps, { time, live = false, now = null } = {}) {
  const rows = frame(steps, time, live);
  return {
    timeline: intervals(rows, time, live, now),
    reviews: reviewTrace(rows),
    recoveries: recoveryTrace(rows, steps),
    breakdowns: {
      Model: breakdown(rows, "model"),
      Effort: breakdown(rows, "effort"),
      "Provider account": breakdown(rows, "account"),
    },
  };
}
