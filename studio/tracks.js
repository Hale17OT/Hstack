import { liveStates } from "./summary.js";

const ms = (value) => {
  const time = Date.parse(value);
  return Number.isFinite(time) ? time : null;
};

// Work often resumes hours after a turn ends. Idle time collapses to a narrow
// break so that the recorded work keeps its shape.
export function timeScale(intervals) {
  const busy = [];
  for (const [start, end] of [...intervals].sort((a, b) => a[0] - b[0])) {
    const last = busy.at(-1);
    if (last && start <= last.end) last.end = Math.max(last.end, end);
    else busy.push({ start, end });
  }
  const working = busy.reduce((sum, b) => sum + b.end - b.start, 0);
  const longIdle = Math.max(60000, working * 0.15);
  const segments = [];
  for (const block of busy) {
    const last = segments.at(-1);
    if (last && block.start - last.end <= longIdle) last.end = block.end;
    else segments.push({ ...block });
  }
  const breaks = segments.length - 1;
  const breakWidth = breaks > 0 ? Math.min(4, 30 / breaks) : 0;
  const total = segments.reduce((sum, s) => sum + s.end - s.start, 0);
  const room = 100 - breakWidth * Math.max(0, breaks);
  let from = 0;
  for (const segment of segments) {
    segment.from = from;
    segment.to =
      from +
      (total
        ? (room * (segment.end - segment.start)) / total
        : room / segments.length);
    from = segment.to + breakWidth;
  }
  return {
    segments,
    gaps: segments.slice(1).map((next, i) => ({
      from: segments[i].to,
      to: next.from,
      ms: next.start - segments[i].end,
    })),
    x(time) {
      for (const s of segments) {
        if (time < s.start) return s.from;
        if (time <= s.end)
          return s.end === s.start
            ? s.from
            : s.from + ((s.to - s.from) * (time - s.start)) / (s.end - s.start);
      }
      return segments.at(-1)?.to ?? 0;
    },
  };
}

function bars(steps, until) {
  return steps.flatMap((step) => {
    const start = ms(step.start);
    if (start === null) return [];
    const recorded = ms(step.end);
    const open = !step.end && liveStates.has(step.status);
    // A step without an end is a point unless it is still running.
    const end = Math.max(start, recorded ?? (open ? (until ?? start) : start));
    return [{ step, start, end, open }];
  });
}

export function buildTracks(steps, until) {
  const timed = bars(steps, until);
  const scale = timeScale(timed.map(({ start, end }) => [start, end]));
  const placed = new Map(
    timed.map(({ step, start, end, open }) => {
      const left = scale.x(start);
      return [
        step.id,
        { left, width: scale.x(end) - left, ms: end - start, open },
      ];
    }),
  );
  const visible = new Set(steps.map((s) => s.id));
  const children = new Map();
  for (const step of steps) {
    const key = visible.has(step.parentId) ? step.parentId : null;
    if (!children.has(key)) children.set(key, []);
    children.get(key).push(step);
  }
  const byStart = (a, b) =>
    (ms(a.start) ?? Infinity) - (ms(b.start) ?? Infinity);
  const rows = [];
  const visit = (step, depth) => {
    const nested = (children.get(step.id) ?? []).sort(byStart);
    rows.push({
      step,
      depth,
      agents: nested.length,
      bar: placed.get(step.id) ?? null,
    });
    for (const child of nested) visit(child, depth + 1);
  };
  for (const step of (children.get(null) ?? []).sort(byStart)) visit(step, 0);
  return { rows, scale };
}

// A run at a glance: overlapping work stacks into at most four lanes.
export function miniature(steps, until) {
  const delegated = steps.filter((s) => s.parentId);
  const timed = bars(delegated.length ? delegated : steps, until).sort(
    (a, b) => a.start - b.start,
  );
  const scale = timeScale(timed.map(({ start, end }) => [start, end]));
  const ends = [];
  return timed.map(({ step, start, end }) => {
    let lane = ends.findIndex((time) => time <= start);
    if (lane < 0) lane = Math.min(ends.length, 3);
    ends[lane] = Math.max(ends[lane] ?? 0, end);
    const left = scale.x(start);
    return { step, lane, left, width: scale.x(end) - left };
  });
}
