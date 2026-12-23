import React, { useEffect, useRef } from "react";
import { Search } from "lucide-react";
import { agentsOf, isFailure, isLive, runName, stepName } from "./summary.js";
import { ago, count, dayName, dateTime, elapsed } from "./format.js";
import { Legend, Mark, MiniTracks, statusName, useNow } from "./ui.jsx";
import { family, families, modelLabel } from "./models.js";

export function RunRow({ run, open, now }) {
  const agents = agentsOf(run);
  const failed = agents.filter(isFailure).length;
  const work = agents.map(stepName);
  const time = elapsed(run, now);
  return (
    <button className="run-row" onClick={() => open(run.id)}>
      <Mark state={run.status} />
      <span className="run-text">
        <strong>{runName(run)}</strong>
        <span className="run-work">
          {work.length
            ? work.slice(0, 3).join(", ") +
              (work.length > 3 ? `, and ${work.length - 3} more` : "")
            : run.source === "workflow"
              ? run.steps.slice(0, 3).map(stepName).join(", ") ||
                "No steps recorded"
              : "The main agent worked alone"}
        </span>
        <span className="facts">
          <span className="sr-only">{statusName(run.status)}</span>
          <span>{run.project || "No project"}</span>
          {run.source !== "delegation" && <span>{run.title}</span>}
          <span title={dateTime(run.start)}>
            {ago(run.latestStart ?? run.start, now)}
          </span>
        </span>
      </span>
      <MiniTracks steps={run.steps} until={now} />
      <span className="run-numbers">
        <span>{time ?? "No duration"}</span>
        <span className="quiet">
          {agents.length ? count(agents.length, "agent") : "No agents"}
        </span>
        {failed > 0 && <span className="bad">{failed} failed</span>}
      </span>
    </button>
  );
}

const outcomes = {
  "": "Any outcome",
  live: "Running",
  completed: "Completed",
  trouble: "With failures",
  stopped: "Failed or stopped",
};
function hasOutcome(run, wanted) {
  if (!wanted) return true;
  if (wanted === "live") return isLive(run);
  if (wanted === "completed") return run.status === "completed";
  if (wanted === "trouble") return run.steps.some(isFailure);
  return !isLive(run) && run.status !== "completed";
}

export const noFilters = {
  query: "",
  project: "",
  workflow: "",
  model: "",
  outcome: "",
  group: "day",
};

const unique = (values) => [...new Set(values.filter(Boolean))].sort();

export default function Runs({
  runs,
  open,
  filters,
  change,
  hasMore,
  loading,
  loadOlder,
}) {
  const now = useNow(runs.some(isLive));
  const search = useRef(null);
  useEffect(() => {
    function focus(event) {
      if (
        event.key !== "/" ||
        event.target.closest("input, select, textarea, dialog")
      )
        return;
      event.preventDefault();
      search.current?.focus();
    }
    window.addEventListener("keydown", focus);
    return () => window.removeEventListener("keydown", focus);
  }, []);
  const set = (key) => (event) =>
    change({ ...filters, [key]: event.target.value });
  const words = filters.query.toLowerCase().split(/\s+/).filter(Boolean);
  const matches = runs.filter((run) => {
    if (filters.project && run.project !== filters.project) return false;
    if (filters.workflow && run.workflow !== filters.workflow) return false;
    if (
      filters.model &&
      !run.steps.some((s) => s.model && family(s.model) === filters.model)
    )
      return false;
    if (!hasOutcome(run, filters.outcome)) return false;
    const text = [
      run.name,
      run.title,
      run.project,
      run.id,
      run.threadId,
      ...run.steps.flatMap((s) => [
        s.name,
        s.label,
        s.failure,
        modelLabel(s.model),
        s.assignment?.name,
      ]),
    ]
      .join(" ")
      .toLowerCase();
    return words.every((word) => text.includes(word));
  });
  const groups = new Map();
  for (const run of matches) {
    const key =
      filters.group === "day"
        ? isLive(run)
          ? "Running now"
          : dayName(run.latestStart ?? run.start, now)
        : filters.group === "project"
          ? run.project || "No project"
          : filters.group === "thread"
            ? run.threadId || "No conversation"
            : "";
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(run);
  }
  const filtered = Object.keys(noFilters).some(
    (key) => key !== "group" && filters[key],
  );
  return (
    <section className="page">
      <header className="page-head">
        <h1>Runs</h1>
        <Legend />
      </header>
      <div className="filters">
        <label className="search">
          <Search size={16} aria-hidden="true" />
          <input
            ref={search}
            type="search"
            aria-label="Search runs"
            placeholder="Search runs, agents, failures"
            value={filters.query}
            onChange={set("query")}
          />
          <kbd aria-hidden="true">/</kbd>
        </label>
        <select
          aria-label="Project"
          value={filters.project}
          onChange={set("project")}
        >
          <option value="">All projects</option>
          {unique([...runs.map((r) => r.project), filters.project]).map((p) => (
            <option key={p}>{p}</option>
          ))}
        </select>
        <select
          aria-label="Workflow"
          value={filters.workflow}
          onChange={set("workflow")}
        >
          <option value="">All workflows</option>
          {unique(runs.map((r) => r.workflow)).map((key) => (
            <option key={key} value={key}>
              {key === "delegation"
                ? "Direct delegation"
                : key
                    .replaceAll("-", " ")
                    .replace(/^pr /, "PR ")
                    .replace(/^./, (c) => c.toUpperCase())}
            </option>
          ))}
        </select>
        <select
          aria-label="Model"
          value={filters.model}
          onChange={set("model")}
        >
          <option value="">All models</option>
          {Object.entries(families).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
        <select
          aria-label="Outcome"
          value={filters.outcome}
          onChange={set("outcome")}
        >
          {Object.entries(outcomes).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
        <select
          aria-label="Group by"
          value={filters.group}
          onChange={set("group")}
        >
          <option value="day">Group by day</option>
          <option value="project">Group by project</option>
          <option value="thread">Group by conversation</option>
          <option value="">No groups</option>
        </select>
      </div>
      <p className="result-count" role="status">
        {filtered
          ? `${matches.length} of ${count(runs.length, "run")}`
          : count(runs.length, "run")}
        {filtered && (
          <button
            className="text-button"
            onClick={() => change({ ...noFilters, group: filters.group })}
          >
            Clear filters
          </button>
        )}
      </p>
      {[...groups].map(([key, items]) => (
        <section className="run-group" key={key}>
          {key && (
            <h2>
              {filters.group === "thread" && items[0].threadId
                ? runName(items[0])
                : key}{" "}
              <span className="quiet">{items.length}</span>
            </h2>
          )}
          {items.map((run) => (
            <RunRow key={run.id} run={run} open={open} now={now} />
          ))}
        </section>
      ))}
      {!matches.length && (
        <p>
          No loaded run matches.{" "}
          {hasMore
            ? "Clear a filter or load older runs."
            : "Clear a filter or change your search."}
        </p>
      )}
      {hasMore && (
        <button className="button" onClick={loadOlder} disabled={loading}>
          {loading ? "Loading older runs…" : "Load older runs"}
        </button>
      )}
    </section>
  );
}
