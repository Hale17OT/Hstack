// Usage-aware delivery workflows with cross-provider fallback routing.
import { deliveryRouter } from "./shared/delivery-routing.ts?quota=4";
import { uiBuild, uiDesign, uiPlanning, uiReview } from "./shared/ui-delivery.ts";

import { journeyDesign, journeyPlanning, journeyVerification } from "./shared/journey-delivery.ts";
import { operationsBuild, operationsPlanning, operationsReview } from "./shared/backend-operations.ts";

const { workflow, ask, stop, title, within } = T3;

const Payload = Schema.Struct({ project: Schema.String, task: Schema.String, parentProviderInstanceId: Schema.String });
const TextList = Schema.Array(Schema.String);
const Specialties = {
  engineering: Schema.Literals(["standard", "advanced", "mixed"]),
  creative: Schema.Boolean,
  performance: Schema.Boolean,
  crossSystem: Schema.Boolean,
  critical: Schema.Boolean,
};
const classify = "Set creative for 3D, games, simulations, advanced motion or bespoke creative sites. Use engineering advanced for these, complex migrations or difficult refactors. For projects use mixed when separable advanced components coexist with standard features, identifying boundaries in the plan. Set performance for measured optimization or rendering budgets, crossSystem for broad dependency analysis or large diffs, critical for exceptional architecture, high-risk migrations, concurrency or data integrity decisions. Default to standard and false when absent.";
const Route = Schema.Struct({
  ...Specialties,
  scope: Schema.Literals(["frontend", "backend", "full-stack"]),
  substantial: Schema.Boolean,
  visualDesign: Schema.Boolean,
  uxFlow: Schema.Boolean,
  risk: Schema.String,
  criteria: TextList,
  baseline: Schema.String,
  approach: Schema.String,
});
const Plan = Schema.Struct({
  ...Specialties,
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
  renderedEvidence: TextList,
  recurring: Schema.Boolean,
  advancedFix: Schema.Boolean,
});

const Critique = Schema.Struct({ findings: TextList, summary: Schema.String, blocker: Schema.String });
const Assessment = Schema.Struct({ summary: Schema.String, checks: TextList, blocker: Schema.String });
const advanced = work => work.creative || work.engineering !== "standard";

function reviewer(work, { risk = "", ui = false, visual = false } = {}) {
  const risky = ui ? "review-risk" : "review-risk-code";
  if (work.critical) return risky;
  if (work.performance) return "review-performance";
  if (work.creative || visual) return "review-visual";
  if (advanced(work)) return risky;
  if (work.crossSystem) return "review-systems";
  return risk.trim() ? risky : "review-standard";
}

function* assess(router, project, name, role, context, instructions) {
  const result = yield* router.stage(name, project, role, Assessment,
    brief(context, "Read-only. Leave all files untouched. Give concrete evidence in checks.", instructions));
  if (result.value.blocker.trim() || !result.value.checks.some(check => check.trim())) {
    return yield* stop(name + " blocked: " + (result.value.blocker || "missing evidence"));
  }
  return section(name, result.value);
}

function* prepare(router, project, work, context) {
  if (work.substantial || work.crossSystem) context = brief(context, yield* assess(router, project,
    "map-code", "map", context, "Map the relevant code before planning. Trace the entry points, callers, data flow, state ownership, existing patterns to reuse and tests. Cite files and symbols. Report dependencies, regression risks and unknowns. Describe what exists and leave the approach to the planner."));
  if (work.critical) context = brief(context, yield* assess(router, project, "architecture-assessment",
    "escalate", context, "Resolve the consequential engineering decision. Check integrity, migration, concurrency and recovery where relevant."));
  if (work.performance) context = brief(context, yield* assess(router, project,
    "systems-baseline", "diagnose", context, "Measure the baseline, isolate bottlenecks and define a repeatable benchmark. For greenfield work define a target and measure the first working slice."));
  return context;
}

// Opus defines flows and checks the result. Astra owns the visual direction and its revision.
function* shapeUi(router, project, name, context, instructions, { creative, uxFlow }) {
  if (uxFlow) {
    const flows = yield* router.stage(name + "-flows", project, "ux", Design, brief(context, journeyDesign,
      "Define the UX flows and information architecture only: screens, steps, navigation, states and recovery. Leave visual direction to the designer and files untouched."));
    if (flows.value.blocker.trim()) return flows.value;
    context = brief(context, section("UX flows and information architecture", flows.value));
  }
  const role = creative ? "prototype" : "design";
  const draft = yield* router.stage(name, project, role, Design, brief(context, instructions));
  if (creative || draft.value.blocker.trim()) return draft.value;
  const critique = yield* router.stage(name + "-critique", project, "critique", Critique, brief(
    context, section("Proposed design", draft.value),
    "Critique this design once, read-only. Check usability, missing states, accessibility and fit to the brief and references. Return only findings that should change the design, each with its evidence. Leave findings empty if it is ready."),
    { excludedFamilies: [draft.family] });
  if (critique.value.blocker.trim()) return { ...draft.value, blocker: critique.value.blocker };
  if (!critique.value.findings.some(finding => finding.trim())) return draft.value;
  return (yield* router.continueOrFallback(name + "-revision", project, draft, role, Design, brief(
    context, instructions, section("Current design", draft.value), section("Critique", critique.value),
    "Revise the design once. Address each valid finding and explain any you reject in summary. Return the complete updated handoff."))).value;
}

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

function* verifyWithReview(router, project, reviewRole, context, initial, reviewUi, prefix = "", performance = false) {
  const reviewPrompt = [
    context,
    "Review the current diff independently and leave source and deliverable files untouched. Reproduce the changed journey or caller behavior and check applicable regressions. For backend changes exercise the real API, job, CLI or persistence boundary and the applicable permission, compatibility and data risks.",
    journeyVerification,
    operationsReview,
    "Set recurring only for the same underlying defect surviving the previous fix. Set advancedFix for findings requiring advanced engineering or creative work. Return empty renderedEvidence for backend-only work.",
    ...(performance ? ["Repeat the benchmark under the original conditions and report measured before/after or target comparison. Block if unavailable."] : []),
    ...(reviewUi ? [uiReview, "Personally open the current running UI on every pass. Walk changed interactions at affected desktop/mobile sizes, inspect screenshots against references and inspect recordings or sampled frames for motion. For 3D check cameras, lighting, materials, clipping, controls and frame performance. Record viewport, actions, results and artifact references in renderedEvidence. Block if unable to inspect."] : []),
    "Confirm each finding against the actual code or running behavior before reporting it. Give its impact and a reproduction or exact evidence, and omit speculative or purely stylistic comments.",
    "Flag a dependency, layer or scope expansion only when you can identify the concrete cost and a simpler way to meet the same criterion. Return actionable findings with file or route evidence and checks actually run. Use changes-requested for fixable findings, and blocked if sufficient verification is impossible due to an external dependency.",
  ];

  let currentBuild = initial;
  let currentReview = yield* router.stage(
    prefix + "independent-review",
    project,
    reviewRole,
    Review,
    brief(...reviewPrompt, section("Implementation and reproduction", currentBuild.value)),
    { excludedFamilies: router.authors() },
  );

  let repeats = 0;
  for (let round = 1; ; round += 1) {
    const review = currentReview.value;
    if (reviewUi && !review.renderedEvidence.some(item => item.trim())) {
      return yield* stop("Missing independent rendered UI evidence: " + review.summary);
    }
    if (review.verdict === "pass" && review.findings.length === 0 && review.checks.some((check) => check.trim())) {
      return { build: currentBuild.value, review, fallbacks: router.fallbacks() };
    }
    if (review.verdict !== "changes-requested" || review.findings.length === 0) {
      return yield* stop(`Review requires attention: ${review.summary}`);
    }

    const suffix = round === 1 ? "" : `-${round}`;
    repeats = round > 1 && review.recurring ? repeats + 1 : 0;
    if (repeats >= 2) {
      const diagnosis = yield* assess(router, project, prefix + "diagnose-recurring" + suffix,
        "escalate", brief(context, section("Build", currentBuild.value), section("Review", review)),
        "Identify the root cause of the repeated defect and a discriminating regression test.");
      context = brief(context, diagnosis);
      repeats = 0;
    }
    const fixed = yield* router.continueOrFallback(
      prefix + `fix-reviewed-findings${suffix}`,
      project,
      currentBuild,
      review.advancedFix ? "advanced" : "implement",
      Build,
      brief(
        context,
        section("Previous implementation", currentBuild.value),
        section("Independent review", review),
        journeyVerification,
        operationsBuild,
        ...(reviewUi ? [uiBuild] : []),
        "Confirm each finding against the code or a reproduction before changing anything. Fix confirmed findings with focused changes. Leave the code alone for a false alarm and record the evidence in limitations for the reviewer to recheck. Rerun affected checks and return the full updated reproduction and handoff.",
      ),
      {
        forceAlternate: true,
        excludedFamilies: [currentReview.family],
      },
    );
    const fixBlocker = verificationBlocker(fixed.value);
    if (fixBlocker) return yield* stop(`Review fixes blocked: ${fixBlocker}`);
    currentBuild = fixed;

    currentReview = yield* router.stage(
      prefix + `verify-review-fixes${suffix}`,
      project,
      reviewRole,
      Review,
      brief(
        ...reviewPrompt,
        section("Previous findings", review),
        section("Updated implementation and reproduction", fixed.value),
        "Verify the fixes against the current checkout. Weigh recorded evidence for disputed findings and withdraw any that do not hold. Also check for regressions they could have introduced.",
      ),
      {
        preferredModel: currentReview.model,
        excludedFamilies: router.authors(),
      },
    );
  }

}

function* deliverTask(project, context, router) {
  const route = yield* router.stage("inspect-and-route", project, "plan", Route, brief(
    context,
    journeyPlanning,
    operationsPlanning,
    classify,
    "Inspect the relevant code and working tree read-only. Classify actual impact as frontend, backend, or full-stack. Mark substantial for cross-layer contracts, multi-flow work or a meaningful architectural decision. Use visualDesign for a new flow or control, redesign, or materially different layout, responsive behavior, motion or interaction. Set uxFlow only when the change adds or restructures a multi-step flow, navigation or information architecture. Keep routine edits that follow an existing pattern on the short path. Identify specific risks such as authorization, data migration, retries, compatibility or release recovery, or return an empty risk string. Capture acceptance criteria, a real reproduction or baseline and the smallest viable edit. For an affected journey, use baseline for its entry and starting context, criteria for the observed outcome and recovery, and approach for relevant handoffs. Compare two practical shapes only for a meaningful design decision.",
  ));
  let task = route.value;
  let routed = yield* prepare(router, project, task, brief(context, section("Scope and acceptance evidence", task)));
  if (task.substantial) {
    const { criteria, baseline, approach, risk } = (yield* router.continueOrFallback("plan-from-map", project, route, "plan", Route, brief(
      routed,
      "Finalize the technical plan read-only from the code map and any assessments. Correct the initial approach, criteria, baseline and risk where the evidence disagrees. Put the ordered approach and its verification in approach, and keep it to the smallest viable change.",
    ))).value;
    // Keep the first classification so a revised plan cannot skip review.
    task = { ...task, criteria, baseline, approach, risk: risk.trim() || task.risk };
    routed = brief(routed, section("Final technical plan (supersedes the initial scope)", task));
  }
  const design = (task.visualDesign || task.creative || task.uxFlow) && task.scope !== "backend"
    ? yield* shapeUi(router, project, "shape-ui-change", routed, brief(
        "Inspect the closest existing rendered flow and the supplied references. Keep the handoff scoped to the change and leave files untouched. Return artifactPaths only for existing references or artifacts.",
        uiDesign,
        journeyDesign,
      ), task)
    : null;
  if (design?.blocker.trim()) return yield* stop(`Design blocked: ${design.blocker}`);

  const buildContext = brief(routed, ...(design ? [section("UI design handoff", design)] : []));
  const implementation = brief(
    buildContext,
    journeyVerification,
    operationsBuild,
    ...(task.scope !== "backend" ? [uiBuild] : []),
    "Implement and verify the scoped task. For backend work, verify the normal boundary and relevant failure paths with real local dependencies or the project's test harness. For full-stack work, exercise the journey through both layers and verify any persistence or contract change. Check that nearby behavior still works.",
  );
  const build = yield* router.stage("implement-and-verify", project, advanced(task) ? "advanced" : "implement", Build, implementation);
  const blocker = verificationBlocker(build.value);
  if (blocker) return yield* stop(`Task verification blocked: ${blocker}`);

  if (advanced(task) || task.critical || task.performance || task.crossSystem || task.substantial || task.scope === "full-stack" || task.visualDesign || task.uxFlow || task.risk.trim()) {
    return yield* verifyWithReview(router, project, reviewer(task, { risk: task.risk, ui: task.scope !== "backend", visual: (task.visualDesign || task.uxFlow) && task.scope !== "backend" }), buildContext, build, task.scope !== "backend", "", task.performance);
  }
  return { build: build.value, fallbacks: router.fallbacks() };
}

function* deliverProject(project, context, router) {
  const requirementsBrief = brief(
    context,
    classify,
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

  const planned = yield* prepare(router, project, plan, brief(context, section("Requirements and technical plan", plan)));
  const design = plan.hasUi
    ? yield* shapeUi(router, project, "design-primary-journeys", planned, brief(
        "Read both planning documents and translate the requirements into UI design artifacts. Create an inspectable visual design or prototype for the primary journeys and a concise design handoff. Use existing design files/tools and references when available. Otherwise create a standalone local prototype that can be opened without an app stack, plus repo-local handoff notes.",
        uiDesign,
        journeyDesign,
        "Use realistic content and include the primary journey from entry to outcome. Check the design at target viewport sizes and link screen or flow decisions to acceptance IDs. Keep prototype code outside production app code.",
      ), { creative: plan.creative && plan.engineering !== "mixed", uxFlow: true })
    : null;
  if (design?.blocker.trim()) return yield* stop(`UI design blocked: ${design.blocker}`);
  if (design && design.artifactPaths.length === 0) return yield* stop("UI design needs an inspectable artifact.");

  let spec = brief(planned, ...(design ? [section("UI design artifacts and handoff", design)] : []));
  const mixed = plan.engineering === "mixed";
  if (mixed && plan.creative && plan.hasUi) {
    const prototype = yield* router.stage("prototype-specialist-interaction", project, "prototype", Design,
      brief(spec, uiDesign, "Prove the advanced interaction in an inspectable prototype outside production code. Define integration boundaries, asset budgets, accessibility and fallback."));
    if (prototype.value.blocker.trim() || !prototype.value.artifactPaths.length)
      return yield* stop("Prototype blocked: " + (prototype.value.blocker || "missing artifact"));
    spec = brief(spec, section("Advanced prototype", prototype.value));
  }
  const coreRole = advanced(plan) ? "advanced" : "implement";
  const coreSlice = yield* router.stage(
    "build-core-slice",
    project,
    coreRole,
    Build,
    brief(
      spec,
      journeyVerification,
      operationsBuild,
      ...(design ? [uiBuild] : []),
      mixed ? "Include the advanced component and its real integration in this slice. Leave routine expansion to the next builder." : "",
      "Read the referenced artifacts and confirm they are usable before implementing. Build and verify the simplest running end-to-end slice of the primary journey through its actual entry point, including the real data path, schema/fixtures, and key loading/empty/error states when required. Leave the working slice cleanly in the checkout so the next stage can expand it to the full MVP.",
    ),
  );
  const coreBlocker = verificationBlocker(coreSlice.value);
  if (coreBlocker) return yield* stop(`Core slice verification blocked: ${coreBlocker}`);

  const slice = yield* verifyWithReview(router, project, reviewer(plan, { ui: plan.hasUi, visual: plan.hasUi }),
    brief(spec, "Assess only the representative slice before expansion. Inspect its running behavior and diff. Check the plan, interfaces and architecture. For performance record first-slice measurements."),
    coreSlice, plan.hasUi, "slice-");
  spec = brief(spec, section("Accepted slice", slice.build), section("Slice assessment", slice.review));
  const build = yield* router.continueOrFallback(
    "complete-mvp-build",
    project,
    coreSlice,
    mixed ? "implement" : coreRole,
    Build,
    brief(
      spec,
      mixed ? "Complete standard features and glue around the accepted advanced component. Preserve its interface." : "",
      journeyVerification,
      operationsBuild,
      ...(design ? [uiBuild] : []),
      "Inspect the completed core slice in the current checkout and complete the remaining MVP journeys in dependency order using the accepted design and smallest working architecture.",
      "Apply the design to the running app and connect real behavior, including relevant loading, empty, success and failure states. Exercise the primary journeys and verify the requirements IDs. Add lightweight regression coverage where existing checks would miss a meaningful failure.",
      "Leave a runnable handoff with setup, environment variable names without secret values, launch/build/check commands and reproducible sample journeys. Reconcile changed decisions and deferred work with the plan. Return the files, exact run and check evidence, remaining limits and any unmet requirement as a blocker.",
    ),
    { forceAlternate: mixed || coreSlice.family !== "codex" || slice.build !== coreSlice.value },
  );
  const blocker = verificationBlocker(build.value);
  if (blocker) return yield* stop(`App verification blocked: ${blocker}`);

  const release = yield* verifyWithReview(router, project, reviewer(plan, { ui: plan.hasUi, visual: plan.hasUi }), spec, build, plan.hasUi, "", plan.performance);
  return { ...release, plan, design, sliceReview: slice.review };
}

function delivery(name, version, execute) {
  return workflow(name, { version, payload: Payload }, Effect.fn(function* ({ project, task, parentProviderInstanceId }, run) {
    if (!project.trim() || !task.trim()) return yield* stop("Provide a T3 project ID or absolute folder path and a brief.");
    yield* title(task.trim());
    const context = brief(section("User brief and references", task), guardrails);
    const router = deliveryRouter(run.id, parentProviderInstanceId);
    return yield* within("hale-delivery-checkout", { limit: 1 }, Effect.gen(function* () {
      return yield* execute(project, context, router);
    }));
  }));
}

export default [
  delivery("task-delivery", 12, deliverTask),
  delivery("project-delivery", 13, deliverProject),
];
