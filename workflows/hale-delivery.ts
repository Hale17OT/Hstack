const { workflow, agent, ask, stop, title, within } = T3;

const Payload = Schema.Struct({ project: Schema.String, task: Schema.String });
const TextList = Schema.Array(Schema.String);
const Route = Schema.Struct({
  scope: Schema.Literals(["frontend", "backend", "full-stack"]),
  substantial: Schema.Boolean,
  visualDesign: Schema.Boolean,
  risk: Schema.String,
  criteria: TextList,
  baseline: Schema.String,
  approach: Schema.String,
});
const Plan = Schema.Struct({
  requirementsPath: Schema.String,
  architecturePath: Schema.String,
  hasUi: Schema.Boolean,
  question: Schema.String,
});
const Design = Schema.Struct({
  artifactPaths: TextList,
  summary: Schema.String,
  blocker: Schema.String,
});
const Build = Schema.Struct({
  summary: Schema.String,
  files: TextList,
  reproduce: Schema.String,
  checks: TextList,
  limitations: TextList,
  blocker: Schema.String,
});
const Review = Schema.Struct({
  verdict: Schema.Literals(["pass", "changes-requested", "blocked"]),
  findings: TextList,
  checks: TextList,
  summary: Schema.String,
});

const routine = { instanceId: "codex-routine", model: "gpt-6.1-sol" };
const builder = {
  instanceId: "codex-standard",
  model: "gpt-6.2-sol",
  options: [{ id: "reasoningEffort", value: "medium" }],
};
const releaseReviewer = {
  instanceId: "codex-advanced",
  model: "gpt-6.1-sol",
};
const sonnet = { instanceId: "antigravity", model: "claude-sonnet-5-5" };
const neon = { instanceId: "antigravity", model: "gemini-4-neon" };

const guardrails = [
  "Follow the repository's instructions. Preserve user edits and verify the state of the assigned checkout before editing. Keep delivery work local and leave it in the assigned checkout for the next stage. Do not commit, push, publish, deploy, provision services, use paid APIs, contact anyone, or start other agents.",
  "Choose the smallest complete implementation supported by the acceptance criteria. Reuse working code and established conventions. Keep state ownership clear and use existing interfaces where possible. Tie each new dependency, module boundary, abstraction or migration to a current requirement or reproduced failure. Omit speculative extension points, extra infrastructure, unrelated refactors and duplicate tests or docs.",
  "Use the repository's checks first. Exercise real entry points with local or test data. For a bug, reproduce the old behavior when feasible. Record exact commands or actions, observed and expected behavior, and verification gaps. Report a blocker if a required acceptance criterion cannot be verified.",
].join("\n\n");

const section = (label, value) => `${label}\n${JSON.stringify(value, null, 2)}`;
const brief = (...parts) => parts.join("\n\n");

function verificationBlocker(build) {
  if (build.blocker.trim()) return build.blocker;
  if (!build.reproduce.trim() || !build.checks.some((check) => check.trim())) {
    return "The handoff needs a reproducible walkthrough and at least one observed check.";
  }
  return "";
}

function stage(name, project, model, returns, instructions) {
  return agent(name, { project, model, returns, brief: instructions, timeout: "2 hours" });
}

function* verifyWithReview(project, model, context, initial) {
  const reviewPrompt = [
    context,
    "Review the current diff independently and leave source and deliverable files untouched. Reproduce the changed journey or caller behavior and check applicable regressions. For visible changes compare the real render to the references and exercise relevant responsive, keyboard and error states. For backend changes exercise the real API, job, CLI or persistence boundary and the applicable permission, compatibility and data risks.",
    "Flag a dependency, layer or scope expansion only when you can identify the concrete cost and a simpler way to meet the same criterion. Return actionable findings with file or route evidence and checks actually run. Use changes-requested for fixable findings, and blocked if sufficient verification is impossible due to an external dependency.",
  ];
  const review = (yield* stage("independent-review", project, model, Review, brief(
    ...reviewPrompt,
    section("Implementation and reproduction", initial.value),
  ))).value;
  if (review.verdict === "pass" && review.findings.length === 0 && review.checks.some((check) => check.trim())) {
    return { build: initial.value, review };
  }
  if (review.verdict !== "changes-requested" || review.findings.length === 0) {
    return yield* stop(`Review requires attention: ${review.summary}`);
  }

  const fixed = (yield* agent("fix-reviewed-findings", {
    thread: initial.thread,
    returns: Build,
    timeout: "2 hours",
    brief: brief(context, section("Independent review", review),
      "Fix confirmed findings with focused changes. Rerun affected checks and return the full updated reproduction and handoff."),
  })).value;
  const fixBlocker = verificationBlocker(fixed);
  if (fixBlocker) return yield* stop(`Review fixes blocked: ${fixBlocker}`);

  const recheck = (yield* stage("verify-review-fixes", project, model, Review, brief(
    ...reviewPrompt,
    section("Previous findings", review),
    section("Updated implementation and reproduction", fixed),
    "Verify the fixes against the current checkout and check for regressions they could have introduced.",
  ))).value;
  if (recheck.verdict !== "pass" || recheck.findings.length !== 0 || !recheck.checks.some((check) => check.trim())) {
    return yield* stop(`Review findings remain: ${recheck.summary}`);
  }
  return { build: fixed, review: recheck };
}

function* deliverTask(project, context) {
  const route = yield* stage("inspect-and-route", project, routine, Route, brief(
    context,
    "Inspect the relevant code and working tree read-only. Classify actual impact as frontend, backend, or full-stack. Mark substantial for cross-layer contracts, multi-flow work or a meaningful architectural decision. Use visualDesign for a meaningful visual or interaction decision. Identify specific risks such as authorization, data migration, retries or compatibility, or return an empty risk string. Capture acceptance criteria, a real reproduction or baseline and the smallest viable edit. Compare two practical shapes only for a meaningful design decision.",
  ));
  const task = route.value;
  const routed = brief(context, section("Scope and acceptance evidence", task));
  const design = task.visualDesign && task.scope !== "backend"
    ? (yield* stage("shape-ui-change", project, neon, Design, brief(
        routed,
        "Inspect references and the closest existing rendered flow. Return a concise design handoff covering the requested layout, actions, applicable states, responsive and interaction behavior, and an exact path to check after implementation. Keep files untouched and reuse established components and styles. Return artifactPaths only for existing references or artifacts.",
      ))).value
    : null;
  if (design?.blocker.trim()) return yield* stop(`Design blocked: ${design.blocker}`);

  const buildContext = brief(routed, ...(design ? [section("UI design handoff", design)] : []));
  const implementation = brief(buildContext,
    "Implement and verify the scoped task. For frontend work, walk the rendered flow with relevant data, sizes and states. For backend work, verify the normal boundary and relevant failure paths with real local dependencies or the project's test harness. For full-stack work, exercise the journey through both layers and verify any persistence or contract change. Check that nearby behavior still works.");
  const build = task.substantial
    ? yield* stage("implement-and-verify", project, builder, Build, implementation)
    : yield* agent("implement-and-verify", {
        thread: route.thread, returns: Build, brief: implementation, timeout: "2 hours",
      });
  const blocker = verificationBlocker(build.value);
  if (blocker) return yield* stop(`Task verification blocked: ${blocker}`);

  if (task.substantial || task.scope === "full-stack" || task.visualDesign || task.risk.trim()) {
    const model = design || task.scope === "backend" || task.risk.trim() ? sonnet : neon;
    return yield* verifyWithReview(project, model, buildContext, build);
  }
  return { build: build.value };
}

function* deliverProject(project, context) {
  const requirementsBrief = brief(context,
    "Inspect the target and source material. Write a requirements document in the repo's docs convention, defaulting to docs/requirements.md. State the problem, users and roles, primary journeys, MVP scope and exclusions, measurable acceptance criteria with stable IDs, constraints, assumptions, relevant accessibility and data requirements, and release criteria. Distinguish decisions and open questions. Use practical reversible defaults.",
    "Write a concise companion technical plan, defaulting to docs/architecture.md. Map criteria to implementation slices and verification. For meaningful choices compare two practical shapes, select the simpler adequate system, and explain data and state ownership, API or entry points, validation, integration and failure paths. Cover schema, permissions, migrations, local fixtures, configuration and rollback where applicable. A static product can omit a backend when requirements allow it. Keep the plan anchored to the MVP.",
    "Write or update both documents before submitting a ready result. Return their repo-relative paths and whether the product needs a visual UI. Set question only for a decision that prevents meaningful progress. Return the smallest question that resolves it. Do not implement the app in this stage.");
  const requirements = yield* stage("requirements-and-technical-plan", project, sonnet, Plan, requirementsBrief);
  let plan = requirements.value;
  if (plan.question.trim()) {
    const answer = yield* ask("clarify-requirements", {
      title: plan.question,
      choices: [{ value: "Provide details", requireReason: true }, "Stop"],
      data: { requirements: plan.requirementsPath, architecture: plan.architecturePath },
      timeout: "7 days",
    });
    if (Option.isNone(answer) || answer.value.choice !== "Provide details" || !answer.value.reason?.trim()) {
      return yield* stop(`Requirements need an answer in the question's note: ${plan.question}`);
    }
    plan = (yield* agent("apply-requirements-answer", {
      thread: requirements.thread,
      returns: Plan,
      brief: brief(requirementsBrief, section("User clarification", answer.value.reason.trim()),
        "Resolve the question in the documents with the user's answer and submit the updated paths."),
      timeout: "2 hours",
    })).value;
    if (plan.question.trim()) return yield* stop(`Requirements still blocked: ${plan.question}`);
  }
  if (!plan.requirementsPath.trim() || !plan.architecturePath.trim()) {
    return yield* stop("The requirements and technical plan need file paths before implementation.");
  }

  const planned = brief(context, section("Requirements and technical plan", plan));
  const design = plan.hasUi
    ? (yield* stage("design-primary-journeys", project, neon, Design, brief(
        planned,
        "Read both planning documents and translate the requirements into UI design artifacts. Create an inspectable visual design or prototype for the primary journeys and a concise design handoff. Use existing design files/tools and references when available. Otherwise create a standalone local prototype that can be opened without an app stack, plus repo-local handoff notes.",
        "Define navigation, information hierarchy, screen layouts, realistic content, key interactions, reusable styles, responsive behavior and relevant loading, empty, validation and error states. Include keyboard and focus behavior where applicable. Check the primary design at target viewport sizes and link screen or flow decisions to acceptance IDs. Keep prototype code outside production app code. Return the artifact paths and main design decisions.",
      ))).value
    : null;
  if (design?.blocker.trim()) return yield* stop(`UI design blocked: ${design.blocker}`);
  if (design && design.artifactPaths.length === 0) return yield* stop("UI design needs an inspectable artifact.");

  const spec = brief(planned, ...(design ? [section("UI design artifacts and handoff", design)] : []));
  const build = yield* stage("build-and-verify-app", project, builder, Build, brief(
    spec,
    "Read the referenced artifacts and confirm they are usable before implementing. Build the simplest running slice of the primary journey through its actual entry point, including the real data path when required. Prove the slice locally before adding the remaining MVP slices in dependency order.",
    "Implement the necessary backend and persistence with clear contracts, applicable authorization and validation, safe migration or setup, and realistic local fixtures. Apply the design to the running app and connect real behavior, including relevant loading, empty, success and failure states. Exercise the primary journeys and verify the requirements IDs. Add lightweight regression coverage where existing checks would miss a meaningful failure.",
    "Leave a runnable handoff with setup, environment variable names without secret values, launch/build/check commands and reproducible sample journeys. Reconcile changed decisions and deferred work with the plan. Return the files, exact run and check evidence, remaining limits and any unmet requirement as a blocker.",
  ));
  const blocker = verificationBlocker(build.value);
  if (blocker) return yield* stop(`App verification blocked: ${blocker}`);

  const release = yield* verifyWithReview(project, releaseReviewer, spec, build);
  return { ...release, plan, design };
}

function delivery(name, version, execute) {
  return workflow(name, { version, payload: Payload }, Effect.fn(function* ({ project, task }) {
    if (!project.trim() || !task.trim()) return yield* stop("Provide a T3 project ID or absolute folder path and a brief.");
    yield* title(task.trim());
    const context = brief(section("User brief and references", task), guardrails);
    return yield* within("hale-delivery-checkout", { limit: 1 }, Effect.gen(function* () {
      return yield* execute(project, context);
    }));
  }));
}

export default [
  delivery("task-delivery", 1, deliverTask),
  delivery("project-delivery", 2, deliverProject),
];
