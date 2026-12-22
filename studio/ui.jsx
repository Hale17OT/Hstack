import React from "react";
import { Check, X, Clock, LoaderCircle, Pause } from "lucide-react";
export function Mark({ state }) {
  const Icon =
    {
      completed: Check,
      done: Check,
      failed: X,
      running: LoaderCircle,
      paused: Pause,
    }[state] || Clock;
  return (
    <i className={"mark " + state}>
      <Icon size={14} strokeWidth={2.6} />
    </i>
  );
}
export function modelName(s) {
  return (
    s.model
      ?.replace(/^gpt-([\d.]+)-(.*)/, "$2 $1")
      .replace(/^claude-opus-(\d+)-(\d+)$/, "Opus $1.$2")
      .replace("gemini-4-neon", "Neon 4")
      .replace(/^./, (c) => c.toUpperCase()) ||
    (s.kind === "agent" ? "Agent" : s.kind || "Step")
  );
}
