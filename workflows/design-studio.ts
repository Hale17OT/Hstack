import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { codexRouter } from "./shared/codex-routing.ts?parent=1";
import { MODELS } from "./shared/delivery-routing.ts?parent=1";
import { uiPlanning, uiReview } from "./shared/ui-delivery.ts";

const S = Schema.String;
const Payload = Schema.Struct({
  project: S, task: S, parentProviderInstanceId: S,
  tool: Schema.Literals(["figma", "penpot"]), destination: S,
  writer: Schema.Literals(["astra", "fable"]),
});
const result = fields => Schema.Struct({ ...fields, blocker: S });
const Baseline = result({ target: S, render: S, criteria: S, canEdit: Schema.Boolean });
const Idea = result({ concept: S, tradeoffs: S });
const Direction = result({ specification: S, decisions: S });
const Vote = result({ revision: S, critique: S, coverage: S, approve: Schema.Boolean, changes: S });
const Canvas = result({ target: S, nodes: S, renders: S, handoff: S });
const Check = result({ pass: Schema.Boolean, evidence: S, findings: S });
const other = who => who === "astra" ? "fable" : "astra";
const clean = v => v.approve && !v.changes.trim();

function* studio(input, run) {
  const { project, task, parentProviderInstanceId, tool, destination, writer } = input;
  if (Object.values(input).some(v => !v.trim()) || parentProviderInstanceId === "unknown")
    return yield* T3.stop("Provide the actual supervising provider, project, brief, tool, destination and writer.");
  yield* T3.title("Design Studio · " + task.slice(0, 90));
  const guide = yield* T3.step("studio-guide", { returns: S }, Effect.promise(() =>
    readFile(join(homedir(), ".agents/skills/design-studio/references/studio.md"), "utf8")));
  const select = codexRouter(run.id, parentProviderInstanceId);
  const context = { task, tool, destination, run: run.id };
  function* stage(name, who, returns, instruction, data, write = false) {
    const model = who === "astra" ? yield* select(name, MODELS.astraHigh) : MODELS.fableHigh;
    const brief = [
      write ? "Only edit the approved run-owned design in the stated destination." : "Read-only. No canvas mutations.",
      guide, instruction, JSON.stringify({ ...context, ...data }),
      "Return concise structured fields. Use empty blocker on success. If blocked explain why in blocker. Never invent evidence.",
    ].join("\n\n");
    const attempt = yield* T3.agent.try(name, { project, model, brief, returns, timeout: "1 hour" });
    if (attempt.outcome !== "done")
      return yield* T3.stop(name + " failed. Inspect any partial work before retry. " + attempt.reason);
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
  for (const who of ["astra", "fable"]) {
    pitches[who] = yield* stage("pitch-" + who, who, Idea,
      "Inspect references. Propose an original direction with concrete layout, responsive states and signature interaction. Emphasize " +
      (who === "astra" ? "expressive visual storytelling and interaction." : "distinctive art direction, product clarity and edge cases."), { baseline });
  }

  let previous = null;
  let clarification = "";
  for (let i = 1; ; i++) {
    const revision = "r" + i;
    const direction = yield* stage("synthesize-" + revision, i % 2 ? "astra" : "fable", Direction,
      "Synthesize one buildable specification. Compare both pitches and resolve each prior objection explicitly. Preserve all requirements and prior clarifications.", { baseline, pitches, previous, clarification });
    const proposal = { baseline, pitches, clarification, revision, direction };
    const votes = {};
    for (const who of ["astra","fable"]) {
      const vote = yield* stage("vote-" + who + "-" + revision, who, Vote,
        "As " + who + ", critique the other pitch and this exact specification. Map each requirement to a decision. Echo revision. Approve only if complete, distinctive and implementable. Leave changes empty only on unconditional approval, otherwise list precise objections.", proposal);
      if (vote.revision !== revision || (!vote.approve && !vote.changes.trim()))
        return yield* T3.stop("Invalid " + who + " vote for " + revision);
      votes[who] = vote;
    }
    previous = { revision, direction, votes };
    if (clean(votes.astra) && clean(votes.fable)) break;
    if (i % 3 === 0) {
      const answer = yield* T3.ask("resolve-" + revision, {
        title: "Astra and Fable still disagree. What should guide the next three rounds?",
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
    review = yield* stage("inspect-render-" + i, other(writer), Check,
      uiReview + " Apply to this design prototype only. Independently open the actual nodes and inspect fresh renders. If your MCP cannot access this file, inspect the actual exported images from the writer and disclose export-only review. Never infer visual quality from text. Block if any required check cannot be verified. Report evidence by frame and state. Leave findings empty only on pass. Block if uninspectable or a new direction is needed.", { approved, canvas });
    if (review.pass && !review.findings.trim()) return { writer, tool, approved, canvas, review };
    if (!review.findings.trim()) return yield* T3.stop("Missing actionable findings for " + canvas.nodes);
  }
  return yield* T3.stop("Design incomplete at " + canvas.target + " " + canvas.nodes + ". " + review.findings);
}

export default [T3.workflow("design-studio", { version: 1, payload: Payload },
  Effect.fn(function* (input, run) {
    return yield* T3.within("hale-design-canvas", { limit: 1 }, Effect.gen(function* () {
      return yield* studio(input, run);
    }));
  }))];
