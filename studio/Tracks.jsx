import React, { useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { buildTracks } from "./tracks.js";
import { stepName } from "./summary.js";
import { clock, count, duration } from "./format.js";
import { family, modelName } from "./models.js";
import { Legend, Mark, statusName } from "./ui.jsx";

const timing = (bar) =>
  !bar
    ? "No start time"
    : bar.open
      ? duration(bar.ms) + " so far"
      : bar.ms
        ? duration(bar.ms)
        : "No duration";

export default function Tracks({ steps, active, pick, until, playhead }) {
  const [folded, setFolded] = useState(new Set());
  const { rows, scale } = buildTracks(steps, until);
  const hidden = new Set();
  const visible = rows.filter(({ step }) => {
    if (folded.has(step.parentId) || hidden.has(step.parentId)) {
      hidden.add(step.id);
      return false;
    }
    return true;
  });
  function toggle(id) {
    const next = new Set(folded);
    if (!next.delete(id)) next.add(id);
    setFolded(next);
  }
  // Skip clock labels that would collide with the previous one.
  let last = -Infinity;
  const ticks = scale.segments.filter(({ from }) => {
    if (from - last < 11 || from > 92) return false;
    last = from;
    return true;
  });
  const end = scale.segments.at(-1);
  const used = new Set(
    steps.filter((s) => s.model).map((s) => family(s.model)),
  );
  return (
    <div className="tracks">
      <div className="track-head">
        <Legend
          keys={["sol", "astra", "opus", "neon", "other"].filter((k) =>
            used.has(k),
          )}
        />
        <div className="ruler" aria-hidden="true">
          {ticks.map(({ start, from }) => (
            <span key={start} style={{ left: from + "%" }}>
              {clock(start)}
            </span>
          ))}
          {end && end.to - last > 14 && (
            <span className="ruler-end">{clock(end.end)}</span>
          )}
        </div>
      </div>
      <ul>
        {visible.map(({ step, depth, agents, bar }) => {
          const name = stepName(step);
          const open = !folded.has(step.id);
          const facts = [modelName(step), statusName(step.status), timing(bar)];
          if (step.failure) facts.push(step.failure);
          return (
            <li
              key={step.id}
              className="track"
              data-lead={agents > 0}
              data-depth={depth ? 1 : 0}
              data-active={active === step.id}
            >
              {agents > 0 && (
                <button
                  className="track-fold"
                  aria-expanded={open}
                  aria-label={`${open ? "Hide" : "Show"} ${count(agents, "agent")} under ${name}`}
                  onClick={() => toggle(step.id)}
                >
                  {open ? (
                    <ChevronDown size={16} />
                  ) : (
                    <ChevronRight size={16} />
                  )}
                </button>
              )}
              <button
                className="track-main"
                aria-pressed={active === step.id}
                aria-label={[name, ...facts].join(", ")}
                title={[name, ...facts].join("\n")}
                onClick={() => pick(step.id)}
              >
                <span className="track-label">
                  <Mark state={step.status} />
                  <span>{name}</span>
                  {!open && (
                    <span className="quiet">{count(agents, "agent")}</span>
                  )}
                </span>
                <span className="track-lane">
                  {scale.gaps.map((gap) => (
                    <i
                      key={gap.from}
                      className="track-gap"
                      style={{
                        left: gap.from + "%",
                        width: gap.to - gap.from + "%",
                      }}
                    />
                  ))}
                  {bar && (
                    <span
                      className="clip"
                      data-model={family(step.model)}
                      data-state={step.status}
                      data-lead={agents > 0}
                      data-flip={bar.left + bar.width > 72}
                      data-inside={bar.width > 24}
                      style={{
                        left: bar.left + "%",
                        width: bar.width + "%",
                      }}
                    >
                      <span className="clip-text">
                        <b>{modelName(step)}</b> {timing(bar)}
                      </span>
                    </span>
                  )}
                  {playhead != null && (
                    <i
                      className="playhead"
                      style={{ left: scale.x(playhead) + "%" }}
                    />
                  )}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {scale.gaps.length > 0 && (
        <p className="tracks-note">
          Hatched strips are idle time, shortened to fit. This run was idle for{" "}
          {duration(scale.gaps.reduce((sum, g) => sum + g.ms, 0))} in total.
        </p>
      )}
    </div>
  );
}
