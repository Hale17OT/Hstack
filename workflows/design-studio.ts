import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { codexRouter } from "./shared/codex-routing.ts?quota=2";
import { MODELS } from "./shared/delivery-routing.ts?quota=3";
import { uiPlanning, uiReview } from "./shared/ui-delivery.ts";

const S = Schema.String;
const Payload = Schema.Struct({
  project: S, task: S, parentProviderInstanceId: S,
  tool: Schema.Literals(["figma", "penpot"]), destination: S,
  writer: Schema.Literals(["astra", "opus"]),
  targetScore: Schema.optional(Schema.Number),
});
const result = fields => Schema.Struct({ ...fields, blocker: S });
const Baseline = result({ target: S, render: S, criteria: S, canEdit: Schema.Boolean });
const Idea = result({ concept: S, tradeoffs: S });
const Direction = result({ specification: S, decisions: S });
const Vote = result({ score: Schema.Number, revision: S, critique: S, coverage: S, approve: Schema.Boolean, changes: S });
const Canvas = result({ target: S, nodes: S, renders: S, handoff: S });
const Check = result({ pass: Schema.Boolean, evidence: S, findings: S });
const validScore = n => Number.isFinite(n) && n >= 1 && n <= 10;

function* studio(input, run) {
  const { project, task, parentProviderInstanceId, tool, destination, writer } = input;
  if (Object.values(input).some(v => typeof v === "string" && !v.trim()) || parentProviderInstanceId === "unknown")
    return yield* T3.stop("Provide the actual supervising provider, project, brief, tool, destination and writer.");
  yield* T3.title("Design Studio · " + task.slice(0, 90));
  const panel = ["astra", "opus", "neon"];
  const { targetScore = 1 } = input;
  if (!validScore(targetScore)) return yield* T3.stop("Expected targetScore from 1 to 10.");
  const guide = yield* T3.step("studio-guide", { returns: S }, Effect.promise(() =>
    readFile(join(homedir(), ".agents/skills/design-studio/references/studio.md"), "utf8")));
  const select = codexRouter(run.id, parentProviderInstanceId);
  const context = { targetScore: input.targetScore, task, tool, destination, run: run.id };
  function* stage(step, who, returns, instruction, data, write = false) {
    const model = who === "astra" ? yield* select(step, MODELS.astraHigh)
      : who === "neon" ? MODELS.neonHigh : MODELS.opusHigh;
    const brief = [
      write ? "Only edit the approved run-owned design in the stated destination." : "Read-only. No canvas mutations.",
      guide, instruction, JSON.stringify({ ...context, ...data }),
      "Return concise structured fields. Use empty blocker on success. If blocked explain why in blocker. Never invent evidence.",
    ].join("\n\n");
    const attempt = yield* T3.agent.try(step, { project, model, brief, returns, timeout: "1 hour" });
    if (attempt.outcome !== "done")
      return yield* T3.stop(step + " failed. Inspect any partial work before retry. " + attempt.reason);
    const value = attempt.value;
    if (value.blocker.trim()) return yield* T3.stop(step + ": " + value.blocker);
    for (const [key, field] of Object.entries(value)) {
      if (typeof field === "string" && !field.trim() && !["blocker","changes","findings"].includes(key))
        return yield* T3.stop(step + " missing " + key);
    }
    return value;
  }

  const baseline = yield* stage("inspect-" + tool, writer, Baseline,
    uiPlanning + " Verify authorized MCP target and authoring tools without editing. Return exact stable target IDs, reference and current render evidence (explicit blank if new), and acceptance criteria including protected content.", {});
  if (!baseline.canEdit) return yield* T3.stop("Cannot edit " + baseline.target);
  const pitches = {};
  for (const who of panel) {
    const pitch = yield* stage("pitch-" + who, who, Idea,
      "Inspect references. Propose an original direction with concrete layout, responsive states and signature interaction. Emphasize " +
      (who === "astra" ? "expressive visual storytelling and interaction." :
       who === "neon" ? "UX, accessibility, keyboard navigation and recovery paths." : "distinctive art direction, product clarity and edge cases."), { baseline });
    pitches[who] = pitch;
  }

  let previous = null;
  for (let i = 1; i <= 3; i++) {
    const revision = "r" + i;
    const direction = yield* stage("synthesize-" + revision, panel[i - 1], Direction,
      "Synthesize one buildable specification. Compare all three pitches and resolve each prior objection explicitly. Preserve all requirements.", { baseline, pitches, previous });
    const proposal = { baseline, pitches, revision, direction };
    const votes = {};
    for (const who of panel) {
      const vote = yield* stage("vote-" + who + "-" + revision, who, Vote,
        "Independently critique the competing pitches and this exact specification. Map each requirement to a decision. Echo revision. Score 1-10 for visual quality, product clarity, usability, accessibility and feasibility. Justify in critique. Below targetScore, give actionable changes. Approve only if complete, distinctive and implementable. Leave changes empty only on unconditional approval, otherwise list precise objections.", proposal);
      if (vote.revision !== revision || !validScore(vote.score) || (!vote.approve && !vote.changes.trim()))
        return yield* T3.stop("Invalid " + who + " vote for " + revision);
      votes[who] = vote;
    }
    previous = { revision, direction, votes };
    if (panel.every(who => {
      const vote = votes[who];
      return vote.approve && !vote.changes.trim() && vote.score >= targetScore;
    })) break;
    if (i === 3) return yield* T3.stop("No consensus at r3. Canvas unchanged. " + JSON.stringify(votes));
  }
  const approved = { baseline, targetScore: input.targetScore, ...previous };
  const reviewer = writer === "astra" ? "opus" : "astra";
  let canvas = null;
  let review = null;
  for (let i = 0; i <= 2; i++) {
    const prior = canvas;
    canvas = yield* stage("canvas-" + i, writer, Canvas,
      "Recheck IDs. Echo baseline.target exactly. " + (i ? "Correct only reported defects on the same node roots. Echo prior nodes exactly." : "Create editable frames named with the run ID. Return stable root IDs in nodes.") +
      " Export fresh renders to run-specific local evidence files accessible to the other model when possible. Include frame IDs, exact paths and dimensions. Document prototype behavior and limitations. Block on scope or direction changes.", { approved, prior, review }, true);
    if (canvas.target !== baseline.target || (prior && prior.nodes !== canvas.nodes))
      return yield* T3.stop("Target or root changed. Inspect partial work at " + canvas.target + " " + canvas.nodes);
    review = yield* stage("inspect-render-" + i, reviewer, Check,
      uiReview + " Apply to this design prototype only. Independently open the actual nodes and inspect fresh renders. If your MCP cannot access this file, inspect the actual exported images from the writer and disclose export-only review. Never infer visual quality from text. Block if any required check cannot be verified. Report evidence by frame and state. Leave findings empty only on pass. Block if uninspectable or a new direction is needed.", { approved, canvas });
    if (review.pass && !review.findings.trim()) return { writer, reviewer, tool, approved, canvas, review };
    if (!review.findings.trim()) return yield* T3.stop("Missing actionable findings for " + canvas.nodes);
  }
  return yield* T3.stop("Design incomplete at " + canvas.target + " " + canvas.nodes + ". " + review.findings);
}

export default [T3.workflow("design-studio", { version: 7, payload: Payload },
  Effect.fn(function* (input, run) {
    return yield* T3.within("hale-design-canvas", { limit: 1 }, Effect.gen(function* () {
      return yield* studio(input, run);
    }));
  }))];
