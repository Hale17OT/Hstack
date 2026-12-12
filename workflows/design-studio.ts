import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { codexRouter } from "./shared/codex-routing.ts?parent=1";
import { MODELS, classifyFailure } from "./shared/delivery-routing.ts?parent=1";
import { uiPlanning, uiReview } from "./shared/ui-delivery.ts";

const S = Schema.String;
const Payload = Schema.Struct({
  project: S, task: S, parentProviderInstanceId: S,
  tool: Schema.Literals(["figma", "penpot"]), destination: S,
  writer: Schema.Literals(["astra", "opus", "fable"]),
  allowFable: Schema.optional(Schema.Boolean),
});
const result = fields => Schema.Struct({ ...fields, blocker: S });
const Baseline = result({ target: S, render: S, criteria: S, canEdit: Schema.Boolean });
const Idea = result({ concept: S, tradeoffs: S });
const Direction = result({ specification: S, decisions: S });
const Vote = result({ revision: S, critique: S, coverage: S, approve: Schema.Boolean, changes: S });
const Canvas = result({ target: S, nodes: S, renders: S, handoff: S });
const Check = result({ pass: Schema.Boolean, evidence: S, findings: S });
const clean = v => v.approve && !v.changes.trim();

function* studio(input, run) {
  const { project, task, parentProviderInstanceId, tool, destination, writer } = input;
  if (Object.values(input).some(v => typeof v === "string" && !v.trim()) || parentProviderInstanceId === "unknown")
    return yield* T3.stop("Provide the actual supervising provider, project, brief, tool, destination and writer.");
  if (writer === "fable" && input.allowFable !== true)
    return yield* T3.stop("Fable writing requires explicit paid credit opt-in (allowFable).");
  const partner = input.allowFable === true && writer !== "opus" ? "fable" : "opus";
  yield* T3.title("Design Studio · " + task.slice(0, 90));
  const guide = yield* T3.step("studio-guide", { returns: S }, Effect.promise(() =>
    readFile(join(homedir(), ".agents/skills/design-studio/references/studio.md"), "utf8")));
  const select = codexRouter(run.id, parentProviderInstanceId);
  const context = { task, tool, destination, run: run.id };
  let fallback = null;
  const active = who => who === "fable" && fallback ? "opus" : who;
  function* stage(name, who, returns, instruction, data, write = false) {
    const actor = active(who);
    const step = actor === "opus" && fallback ? (name.includes("fable") ? name.replace("fable", "opus") : name + "-opus") : name;
    const model = actor === "astra" ? yield* select(step, MODELS.astraHigh)
      : actor === "opus" ? MODELS.opusHigh : MODELS.fableHigh;
    const brief = [
      write ? "Only edit the approved run-owned design in the stated destination." : "Read-only. No canvas mutations.",
      guide, actor === "opus" && fallback ? "Opus 5.5 High replaces Fable. Evaluate independently. Before passing rendered review, also explicitly ratify the exact specification in evidence or block." : "",
      instruction, JSON.stringify({ ...context, ...data }),
      "Return concise structured fields. Use empty blocker on success. If blocked explain why in blocker. Never invent evidence.",
    ].join("\n\n");
    const attempt = yield* T3.agent.try(step, { project, model, brief, returns, timeout: "1 hour" });
    if (attempt.outcome !== "done") {
      const reason = String(attempt.reason || "");
      const unavailable = /requires usage credits|insufficient credits|usage_limit|api_error_429|fable.{0,40}unavailable/i.test(reason)
        || classifyFailure(reason) !== "fatal";
      if (actor === "fable" && !write && unavailable && !/cancel|interrupt|schema|mcp|figma|penpot/i.test(reason)) {
        fallback = { from: "fable", to: "opus", stage: name };
        yield* T3.title("Design Studio - Astra + Opus (Fable unavailable) - " + task.slice(0, 70));
        if (writer === "fable" && !name.startsWith("inspect-")) {
          const check = yield* stage("inspect-target", who, Baseline,
            "Verify authoring tools and echo the same target IDs without editing. Block if the baseline changed.", { baseline });
          if (!check.canEdit || check.target !== baseline.target) return yield* T3.stop("Opus cannot verify original target");
        }
        return yield* stage(name, who, returns, instruction, data);
      }
      return yield* T3.stop(step + " failed. Inspect any partial work before retry. " + reason);
    }
    const value = attempt.value;
    if (value.blocker.trim()) return yield* T3.stop(name + ": " + value.blocker);
    for (const [key, field] of Object.entries(value)) {
      if (typeof field === "string" && !field.trim() && !["blocker","changes","findings"].includes(key))
        return yield* T3.stop(name + " missing " + key);
    }
    return value;
  }

  const baseline = yield* stage("inspect-" + tool, writer, Baseline,
    uiPlanning + " Verify authorized MCP target and authoring tools without editing. Return exact stable target IDs, reference and current render evidence (explicit blank if new), and acceptance criteria including protected content.", {});
  if (!baseline.canEdit) return yield* T3.stop("Cannot edit " + baseline.target);
  const pitches = {};
  for (const who of ["astra", partner]) {
    const pitch = yield* stage("pitch-" + who, who, Idea,
      "Inspect references. Propose an original direction with concrete layout, responsive states and signature interaction. Emphasize " +
      (who === "astra" ? "expressive visual storytelling and interaction." : "distinctive art direction, product clarity and edge cases."), { baseline });
    pitches[active(who)] = pitch;
  }

  let previous = null;
  let clarification = "";
  for (let i = 1; ; i++) {
    const revision = "r" + i;
    const direction = yield* stage("synthesize-" + revision, i % 2 ? "astra" : partner, Direction,
      "Synthesize one buildable specification. Compare both pitches and resolve each prior objection explicitly. Preserve all requirements and prior clarifications.", { baseline, pitches, previous, clarification });
    const proposal = { baseline, pitches, clarification, revision, direction };
    const votes = {};
    for (const who of ["astra", partner]) {
      const vote = yield* stage("vote-" + who + "-" + revision, who, Vote,
        "Independently critique the other pitch and this exact specification. Map each requirement to a decision. Echo revision. Approve only if complete, distinctive and implementable. Leave changes empty only on unconditional approval, otherwise list precise objections.", proposal);
      if (vote.revision !== revision || (!vote.approve && !vote.changes.trim()))
        return yield* T3.stop("Invalid " + who + " vote for " + revision);
      votes[active(who)] = vote;
    }
    previous = { revision, direction, votes };
    if (clean(votes.astra) && clean(votes[active(partner)])) break;
    if (i % 3 === 0) {
      const answer = yield* T3.ask("resolve-" + revision, {
        title: "Astra and " + active(partner) + " still disagree. What should guide the next three rounds?",
        choices: [{ value: "Clarify", requireReason: true }, "Stop"], data: previous, timeout: "7 days",
      });
      if (Option.isNone(answer) || answer.value.choice !== "Clarify" || !answer.value.reason?.trim())
        return yield* T3.stop("No consensus at " + revision + ". Canvas unchanged.");
      clarification += "\n" + answer.value.reason.trim();
    }
  }
  const approved = { baseline, clarification, ...previous };
  let canvas = null;
  let review = null;
  for (let i = 0; i <= 2; i++) {
    const prior = canvas;
    canvas = yield* stage("canvas-" + i, writer, Canvas,
      "Recheck IDs. Echo baseline.target exactly. " + (i ? "Correct only reported defects on the same node roots. Echo prior nodes exactly." : "Create editable frames named with the run ID. Return stable root IDs in nodes.") +
      " Export fresh renders to run-specific local evidence files accessible to the other model when possible. Include frame IDs, exact paths and dimensions. Document prototype behavior and limitations. Block on scope or direction changes.", { approved, prior, review }, true);
    if (canvas.target !== baseline.target || (prior && prior.nodes !== canvas.nodes))
      return yield* T3.stop("Target or root changed. Inspect partial work at " + canvas.target + " " + canvas.nodes);
    review = yield* stage("inspect-render-" + i, writer === "astra" ? partner : "astra", Check,
      uiReview + " Apply to this design prototype only. Independently open the actual nodes and inspect fresh renders. If your MCP cannot access this file, inspect the actual exported images from the writer and disclose export-only review. Never infer visual quality from text. Block if any required check cannot be verified. Report evidence by frame and state. Leave findings empty only on pass. Block if uninspectable or a new direction is needed.", { approved, canvas });
    if (review.pass && !review.findings.trim()) return { writer: active(writer), reviewer: active(writer === "astra" ? partner : "astra"), fallback, tool, approved, canvas, review };
    if (!review.findings.trim()) return yield* T3.stop("Missing actionable findings for " + canvas.nodes);
  }
  return yield* T3.stop("Design incomplete at " + canvas.target + " " + canvas.nodes + ". " + review.findings);
}

export default [T3.workflow("design-studio", { version: 3, payload: Payload },
  Effect.fn(function* (input, run) {
    return yield* T3.within("hale-design-canvas", { limit: 1 }, Effect.gen(function* () {
      return yield* studio(input, run);
    }));
  }))];
