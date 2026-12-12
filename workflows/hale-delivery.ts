// Usage-aware delivery workflows with cross-provider fallback routing.
import { deliveryRouter } from "./shared/delivery-routing.ts";
import { uiBuild, uiDesign, uiPlanning, uiReview } from "./shared/ui-delivery.ts";

import { journeyDesign, journeyPlanning, journeyVerification } from "./shared/journey-delivery.ts";
import { operationsBuild, operationsPlanning, operationsReview } from "./shared/backend-operations.ts";

const { workflow, ask, stop, title, within } = T3;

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
  components: TextList,
  states: TextList,
  specialists: TextList,
  verification: TextList,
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

const MAX_REVIEW_ROUNDS = 3;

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

function* verifyWithReview(router, project, reviewRole, context, initial, reviewUi) {
  const reviewPrompt = [
    context,
    "Review the current diff independently and leave source and deliverable files untouched. Reproduce the changed journey or caller behavior and check applicable regressions. For backend changes exercise the real API, job, CLI or persistence boundary and the applicable permission, compatibility and data risks.",
    journeyVerification,
    operationsReview,
    ...(reviewUi ? [uiReview] : []),
    "Flag a dependency, layer or scope expansion only when you can identify the concrete cost and a simpler way to meet the same criterion. Return actionable findings with file or route evidence and checks actually run. Use changes-requested for fixable findings, and blocked if sufficient verification is impossible due to an external dependency.",
  ];

  let currentBuild = initial;
  let currentReview = yield* router.stage(
    "independent-review",
    project,
    reviewRole,
    Review,
    brief(...reviewPrompt, section("Implementation and reproduction", currentBuild.value)),
    { avoidFamily: currentBuild.family },
  );

  for (let round = 1; round <= MAX_REVIEW_ROUNDS; round += 1) {
    const review = currentReview.value;
    if (review.verdict === "pass" && review.findings.length === 0 && review.checks.some((check) => check.trim())) {
      return { build: currentBuild.value, review, fallbacks: router.fallbacks() };
    }
    if (review.verdict !== "changes-requested" || review.findings.length === 0) {
      return yield* stop(`Review requires attention: ${review.summary}`);
    }

    const suffix = round === 1 ? "" : `-${round}`;
    const fixed = yield* router.continueOrFallback(
      `fix-reviewed-findings${suffix}`,
      project,
      currentBuild,
      "implement",
      Build,
      brief(
        context,
        section("Independent review", review),
        journeyVerification,
        operationsBuild,
        ...(reviewUi ? [uiBuild] : []),
        "Fix confirmed findings with focused changes. Rerun affected checks and return the full updated reproduction and handoff.",
      ),
      {
        forceAlternate: currentBuild.family === currentReview.family,
        avoidFamily: currentReview.family,
      },
    );
    const fixBlocker = verificationBlocker(fixed.value);
    if (fixBlocker) return yield* stop(`Review fixes blocked: ${fixBlocker}`);
    currentBuild = fixed;

    currentReview = yield* router.stage(
      `verify-review-fixes${suffix}`,
      project,
      reviewRole,
      Review,
      brief(
        ...reviewPrompt,
        section("Previous findings", review),
        section("Updated implementation and reproduction", fixed.value),
        "Verify the fixes against the current checkout and check for regressions they could have introduced.",
      ),
      {
        preferredModel: currentReview.model,
        avoidFamily: fixed.family,
      },
    );
  }

  const finalReview = currentReview.value;
  if (
    finalReview.verdict === "pass" &&
    finalReview.findings.length === 0 &&
    finalReview.checks.some((check) => check.trim())
  ) {
    return { build: currentBuild.value, review: finalReview, fallbacks: router.fallbacks() };
  }
  return yield* stop(`Review findings remain after ${MAX_REVIEW_ROUNDS} rounds: ${finalReview.summary}`);
}

function* deliverTask(project, context, router) {
  const route = yield* router.stage("inspect-and-route", project, "routine", Route, brief(
    context,
    journeyPlanning,
    operationsPlanning,
    "Inspect the relevant code and working tree read-only. Classify actual impact as frontend, backend, or full-stack. Mark substantial for cross-layer contracts, multi-flow work or a meaningful architectural decision. Use visualDesign for a new flow or control, redesign, or materially different layout, responsive behavior, motion or interaction. Keep routine edits that follow an existing pattern on the short path. Identify specific risks such as authorization, data migration, retries, compatibility or release recovery, or return an empty risk string. Capture acceptance criteria, a real reproduction or baseline and the smallest viable edit. For an affected journey, use baseline for its entry and starting context, criteria for the observed outcome and recovery, and approach for relevant handoffs. Compare two practical shapes only for a meaningful design decision.",
  ));
  const task = route.value;
  const routed = brief(context, section("Scope and acceptance evidence", task));
  const designRun = task.visualDesign && task.scope !== "backend"
    ? yield* router.stage("shape-ui-change", project, "design", Design, brief(
        routed,
        "Inspect the closest existing rendered flow and the supplied references. Keep the handoff scoped to the change and leave files untouched. Return artifactPaths only for existing references or artifacts.",
        uiDesign,
        journeyDesign,
      ))
    : null;
  const design = designRun?.value ?? null;
  if (design?.blocker.trim()) return yield* stop(`Design blocked: ${design.blocker}`);

  const buildContext = brief(routed, ...(design ? [section("UI design handoff", design)] : []));
  const implementation = brief(
    buildContext,
    journeyVerification,
    operationsBuild,
    ...(task.scope !== "backend" ? [uiBuild] : []),
    "Implement and verify the scoped task. For backend work, verify the normal boundary and relevant failure paths with real local dependencies or the project's test harness. For full-stack work, exercise the journey through both layers and verify any persistence or contract change. Check that nearby behavior still works.",
  );
  const build = task.substantial
    ? yield* router.stage("implement-and-verify", project, "implement", Build, implementation, {
        avoidFamily: designRun ? designRun.family : null,
      })
    : yield* router.continueOrFallback("implement-and-verify", project, route, "implement", Build, implementation, {
        forceAlternate: route.family !== "codex",
        avoidFamily: designRun ? designRun.family : null,
      });
  const blocker = verificationBlocker(build.value);
  if (blocker) return yield* stop(`Task verification blocked: ${blocker}`);

  if (task.substantial || task.scope === "full-stack" || task.visualDesign || task.risk.trim()) {
    const reviewRole = task.risk.trim()
      ? "review-opus-high"
      : (design || task.scope === "backend" ? "review-opus" : "review-neon");
    return yield* verifyWithReview(router, project, reviewRole, buildContext, build, task.scope !== "backend");
  }
  return { build: build.value, fallbacks: router.fallbacks() };
}

function* deliverProject(project, context, router) {
  const requirementsBrief = brief(
    context,
    uiPlanning,
    journeyPlanning,
    operationsPlanning,
    "Inspect the target and source material. Write a requirements document in the repo's docs convention, defaulting to docs/requirements.md. State the problem, users and roles, primary journeys, MVP scope and exclusions, measurable acceptance criteria with stable IDs, constraints, assumptions, relevant accessibility and data requirements, and release criteria. Distinguish decisions and open questions. Use practical reversible defaults.",
    "Write a concise companion technical plan, defaulting to docs/architecture.md. Map criteria to implementation slices and verification. For meaningful choices compare two practical shapes, select the simpler adequate system, and explain data and state ownership, API or entry points, validation, integration and failure paths. Cover schema, permissions, migrations, local fixtures, configuration and rollback where applicable. A static product can omit a backend when requirements allow it. Keep the plan anchored to the MVP.",
    "Write or update both documents before submitting a ready result. Return their repo-relative paths and whether the product needs a visual UI. Set question only for a decision that prevents meaningful progress. Return the smallest question that resolves it. Do not implement the app in this stage.",
  );
  const requirements = yield* router.stage("requirements-and-technical-plan", project, "plan", Plan, requirementsBrief);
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
    plan = (yield* router.continueOrFallback(
      "apply-requirements-answer",
      project,
      requirements,
      "plan",
      Plan,
      brief(
        requirementsBrief,
        section("User clarification", answer.value.reason.trim()),
        "Resolve the question in the documents with the user's answer and submit the updated paths.",
      ),
    )).value;
    if (plan.question.trim()) return yield* stop(`Requirements still blocked: ${plan.question}`);
  }
  if (!plan.requirementsPath.trim() || !plan.architecturePath.trim()) {
    return yield* stop("The requirements and technical plan need file paths before implementation.");
  }

  const planned = brief(context, section("Requirements and technical plan", plan));
  const designRun = plan.hasUi
    ? yield* router.stage("design-primary-journeys", project, "design", Design, brief(
        planned,
        "Read both planning documents and translate the requirements into UI design artifacts. Create an inspectable visual design or prototype for the primary journeys and a concise design handoff. Use existing design files/tools and references when available. Otherwise create a standalone local prototype that can be opened without an app stack, plus repo-local handoff notes.",
        uiDesign,
        journeyDesign,
        "Use realistic content and include the primary journey from entry to outcome. Check the design at target viewport sizes and link screen or flow decisions to acceptance IDs. Keep prototype code outside production app code.",
      ))
    : null;
  const design = designRun?.value ?? null;
  if (design?.blocker.trim()) return yield* stop(`UI design blocked: ${design.blocker}`);
  if (design && design.artifactPaths.length === 0) return yield* stop("UI design needs an inspectable artifact.");

  const spec = brief(planned, ...(design ? [section("UI design artifacts and handoff", design)] : []));
  const coreSlice = yield* router.stage(
    "build-core-slice",
    project,
    "implement",
    Build,
    brief(
      spec,
      journeyVerification,
      operationsBuild,
      ...(design ? [uiBuild] : []),
      "Read the referenced artifacts and confirm they are usable before implementing. Build and verify the simplest running end-to-end slice of the primary journey through its actual entry point, including the real data path, schema/fixtures, and key loading/empty/error states when required. Leave the working slice cleanly in the checkout so the next stage can expand it to the full MVP.",
    ),
    { avoidFamily: designRun ? designRun.family : null },
  );
  const coreBlocker = verificationBlocker(coreSlice.value);
  if (coreBlocker) return yield* stop(`Core slice verification blocked: ${coreBlocker}`);

  const build = yield* router.continueOrFallback(
    "complete-mvp-build",
    project,
    coreSlice,
    "implement",
    Build,
    brief(
      spec,
      section("Completed core slice handoff", coreSlice.value),
      journeyVerification,
      operationsBuild,
      ...(design ? [uiBuild] : []),
      "Inspect the completed core slice in the current checkout and complete the remaining MVP journeys in dependency order using the accepted design and smallest working architecture.",
      "Apply the design to the running app and connect real behavior, including relevant loading, empty, success and failure states. Exercise the primary journeys and verify the requirements IDs. Add lightweight regression coverage where existing checks would miss a meaningful failure.",
      "Leave a runnable handoff with setup, environment variable names without secret values, launch/build/check commands and reproducible sample journeys. Reconcile changed decisions and deferred work with the plan. Return the files, exact run and check evidence, remaining limits and any unmet requirement as a blocker.",
    ),
    { forceAlternate: coreSlice.family !== "codex" },
  );
  const blocker = verificationBlocker(build.value);
  if (blocker) return yield* stop(`App verification blocked: ${blocker}`);

  const release = yield* verifyWithReview(router, project, "review-opus", spec, build, plan.hasUi);
  return { ...release, plan, design };
}

function delivery(name, version, execute) {
  return workflow(name, { version, payload: Payload }, Effect.fn(function* ({ project, task }, run) {
    if (!project.trim() || !task.trim()) return yield* stop("Provide a T3 project ID or absolute folder path and a brief.");
    yield* title(task.trim());
    const context = brief(section("User brief and references", task), guardrails);
    const router = deliveryRouter(run.id);
    return yield* within("hale-delivery-checkout", { limit: 1 }, Effect.gen(function* () {
      return yield* execute(project, context, router);
    }));
  }));
}

export default [
  delivery("task-delivery", 6, deliverTask),
  delivery("project-delivery", 7, deliverProject),
];
