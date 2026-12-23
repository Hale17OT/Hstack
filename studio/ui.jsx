import React, { createContext, useContext, useEffect, useState } from "react";
import {
  Check,
  CircleHelp,
  Clock,
  Hand,
  LoaderCircle,
  Minus,
  Pause,
  X,
} from "lucide-react";
import { accountName, families, family, modelName } from "./models.js";
import { miniature } from "./tracks.js";
export { modelName };

const marks = {
  completed: Check,
  done: Check,
  failed: X,
  running: LoaderCircle,
  starting: LoaderCircle,
  preparing: LoaderCircle,
  waiting: Hand,
  interrupted: Minus,
  cancelled: Minus,
  rolled_back: Minus,
  paused: Pause,
  unknown: CircleHelp,
};
export function Mark({ state }) {
  const Icon = marks[state] || Clock;
  return (
    <i className="mark" data-state={state} aria-hidden="true">
      <Icon size={12} strokeWidth={3} />
    </i>
  );
}

export const statusName = (status) =>
  ({
    completed: "Completed",
    running: "Running",
    interrupted: "Interrupted",
    rolled_back: "Rolled back",
  })[status] ??
  String(status ?? "unknown")
    .replaceAll("_", " ")
    .replace(/^./, (c) => c.toUpperCase());

export function Status({ status, children }) {
  return (
    <span className="status" data-state={status}>
      <Mark state={status} />
      {children ?? statusName(status)}
    </span>
  );
}

export function Model({ step, effort = false }) {
  return (
    <span className="model">
      <i className="swatch" data-model={family(step.model)} />
      {modelName(step)}
      {effort && step.effort && <span className="quiet"> {step.effort}</span>}
    </span>
  );
}

export function Legend({ keys = Object.keys(families) }) {
  return (
    <ul className="legend" aria-label="Model colours">
      {keys.map((key) => (
        <li key={key}>
          <i className="swatch" data-model={key} />
          {families[key]}
        </li>
      ))}
    </ul>
  );
}

export const Accounts = createContext({});
export function useAccountName() {
  const accounts = useContext(Accounts);
  return (id) => accountName(id, accounts);
}

export function useNow(active, every = 1000) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), active ? every : 60000);
    return () => clearInterval(timer);
  }, [active, every]);
  return now;
}

export function MiniTracks({ steps, until }) {
  return (
    <span className="mini" aria-hidden="true">
      {miniature(steps, until).map(({ step, lane, left, width }) => (
        <i
          key={step.id}
          data-model={family(step.model)}
          data-state={step.status}
          style={{ left: left + "%", width: width + "%", top: lane * 7 }}
        />
      ))}
    </span>
  );
}
