import { snapshot, snapshotSchema, rotationSeed, rankAccounts, delegateAccounts, canContinueCodex, readT3Settings } from "./codex-routing.ts?quota=2";

const gpt = (model, value) => ({ model, options: [{ id: "reasoningEffort", value }] });

export const MODELS = {
  solHigh: gpt("gpt-6.2-sol", "high"),
  astraMedium: gpt("gpt-6.3-astra", "medium"),
  astraHigh: gpt("gpt-6.3-astra", "high"),
  neonMedium: {
    instanceId: "antigravity",
    model: "gemini-4-neon",
    options: [{ id: "thought_level", value: "medium" }],
  },
  neonHigh: {
    instanceId: "antigravity",
    model: "gemini-4-neon",
    options: [{ id: "thought_level", value: "high" }],
  },
  opusMedium: {
    instanceId: "claudeAgent",
    model: "claude-opus-5-6",
    options: [{ id: "effort", value: "medium" }],
  },
  opusHigh: {
    instanceId: "claudeAgent",
    model: "claude-opus-5-6",
    options: [{ id: "effort", value: "high" }],
  },
  opusAntigravityMedium: {
    instanceId: "antigravity",
    model: "claude-opus-5-5",
    options: [{ id: "thought_level", value: "medium" }],
  },
  opusAntigravityHigh: {
    instanceId: "antigravity",
    model: "claude-opus-5-5",
    options: [{ id: "thought_level", value: "high" }],
  },
};

export function familyOf(spec) {
  if (!spec?.model) return "unknown";
  if (spec.model.startsWith("gpt-")) return "codex";
  if (spec.model.startsWith("gemini-")) return "neon";
  if (spec.model.startsWith("claude-")) return "claude";
  return spec.instanceId || spec.model;
}

export function bucketKey(spec) {
  const family = familyOf(spec);
  if (family === "codex") return `codex:${spec.instanceId}`;
  if (spec.instanceId === "claudeAgent") return "claudeAgent:claude";
  if (spec.instanceId === "antigravity") {
    return family === "neon" ? "antigravity:gemini" : "antigravity:claude";
  }
  return `${spec.instanceId}:${spec.model}`;
}

export function labelOf(spec) {
  const optionText = spec.options?.length
    ? ` (${spec.options.map((option) => `${option.id}=${option.value}`).join(", ")})`
    : "";
  return `${spec.instanceId}/${spec.model}${optionText}`;
}

const EXHAUSTED_PATTERN =
  /quota[_\s-]*exhausted|resource[_\s-]*exhausted|usage\s+limit|hit\s+your\s+limit|out\s+of\s+(?:extra\s+)?usage|rate[_\s-]*limit|too\s+many\s+requests|\b429\b|insufficient[_\s-]*quota|credit\s+balance|spending\s+limit|billing\s+limit|plan\s+limit|reached\s+your\s+.*quota|not\s+signed\s+in|please\s+sign\s+in|authentication|unauthorized|\b401\b|\b403\b|provider\s+instance.*(?:disabled|not\s+enabled|unavailable)|not\s+enabled|unknown\s+model|model\s+.*not\s+supported/i;

const TRANSIENT_PATTERN =
  /overloaded|\b529\b|\b503\b|temporarily\s+unavailable|service\s+unavailable|at\s+capacity|could\s+not\s+start|failed\s+to\s+start/i;

export function classifyFailure(reason) {
  const text = String(reason || "");
  if (/requires usage credits|insufficient credits/i.test(text)) return "model";
  if (/schema (?:mismatch|validation)|did not match required schema|tests? failed|assertion failed/i.test(text)) return "fatal";
  if (/account (?:usage limit|quota)|shared (?:usage limit|quota)/i.test(text)) return "exhausted";
  if (/unknown model|model[_ -]not[_ -]found|(?:no|lack) access to (?:the )?model|model.{0,70}(?:not supported|unsupported|not available|not enabled|not allowed|access denied|usage limit|quota)|(?:quota|usage limit) for (?:the )?(?:model|gpt-|claude-|gemini-)/i.test(text)) return "model";
  if (/provider (?:outage|unavailable)|service unavailable|\b503\b/i.test(text)) return "outage";
  if (EXHAUSTED_PATTERN.test(text)) return "exhausted";
  if (TRANSIENT_PATTERN.test(text)) return "transient";
  return "fatal";
}

export function enabledProvidersFromSettings(settings) {
  const enabled = new Set();
  for (const [id, entry] of Object.entries(settings?.providerInstances ?? {})) {
    if (entry?.enabled) enabled.add(id);
  }
  return enabled;
}

function specKey(spec) {
  const opts = (spec.options ?? []).map((option) => `${option.id}=${option.value}`).join(",");
  return `${spec.instanceId}|${spec.model}|${opts}`;
}

const modelKey = spec => bucketKey(spec) + "/" + spec.model;
const providerKey = spec => spec.model.startsWith("gpt-") ? "codex" : spec.instanceId;
const isBuild = role => ["plan", "implement", "advanced"].includes(role);

function unavailable(spec, blocked) {
  return blocked.has(bucketKey(spec)) || blocked.has(modelKey(spec)) ||
    blocked.has("provider:" + providerKey(spec));
}

function routes(role, last, avoid, seed) {
  const m = MODELS;
  // Antigravity has no Opus 5.6, so its 5.5 route is only a last-resort Claude fallback.
  const opus = [m.opusMedium, m.opusAntigravityMedium];
  const high = [m.opusHigh, m.opusAntigravityHigh];
  const previous = last ?? (avoid === "codex" ? null : avoid);
  const neonFirst = previous ? previous === "claude" : seed % 2 === 0;
  switch (role) {
    case "plan":
      return [m.astraMedium, m.solHigh, ...(neonFirst ? [m.neonMedium, ...opus] : [...opus, m.neonMedium])];
    case "implement":
      return [m.solHigh, m.astraMedium, ...(neonFirst ? [m.neonMedium, ...opus] : [...opus, m.neonMedium])];
    case "advanced":
      return [m.astraHigh, m.solHigh, ...(neonFirst ? [m.neonHigh, ...high] : [...high, m.neonHigh])];
    case "ux": return [...opus, m.astraHigh, m.neonHigh];
    case "design": return [m.astraHigh, ...opus, m.neonHigh];
    case "critique": return [...opus, m.neonHigh, m.astraHigh];
    case "prototype": return [m.astraHigh, ...high, m.neonHigh];
    case "map": return [m.neonMedium, m.astraHigh, m.solHigh, ...opus];
    case "diagnose": return [...opus, m.astraHigh, m.solHigh, m.neonMedium];
    case "escalate": return [...high, m.astraHigh, m.neonHigh];
    // Author families are excluded later. GPT work goes to Opus, or Neon for risky code without UI. Claude work goes to Sol, or Neon when risky.
    case "review-standard": return [...opus, m.solHigh, m.neonHigh, m.astraHigh];
    case "review-risk": return [...high, m.neonHigh, m.solHigh, m.astraHigh];
    case "review-risk-code": return [m.neonHigh, ...high, m.solHigh, m.astraHigh];
    case "review-visual": return [...high, m.astraHigh, m.neonHigh];
    case "review-systems": return [m.neonMedium, ...opus, m.astraHigh];
    case "review-performance": return [m.neonMedium, m.astraHigh, ...opus];
    default: throw new Error("Unknown delivery role " + role);
  }
}

export function buildCandidates({
  role, rankedCodex = [], enabledProviders, exhaustedBuckets = new Set(),
  lastFallbackFamily, avoidFamily, preferredModel, runSeed = 0, excludedFamilies = [],
  recent = [], offset = 0,
}) {
  const choices = routes(role, lastFallbackFamily, avoidFamily, runSeed);
  const excluded = new Set(excludedFamilies);
  if (role.startsWith("review-") && avoidFamily) excluded.add(avoidFamily);
  // Retry the reporting model on any eligible account before changing models.
  if (preferredModel) {
    choices.unshift(preferredModel);
    if (familyOf(preferredModel) === "claude") {
      const high = preferredModel.options[0].value === "high";
      choices.splice(1, 0, ...(high ? [MODELS.opusHigh, MODELS.opusAntigravityHigh]
        : [MODELS.opusMedium, MODELS.opusAntigravityMedium]));
    }
  }
  const result = new Map();
  for (const choice of choices) {
    if (excluded.has(familyOf(choice))) continue;
    const add = spec => {
      if (enabledProviders && !enabledProviders.has(spec.instanceId)) return;
      if (!unavailable(spec, exhaustedBuckets)) result.set(specKey(spec), spec);
    };
    if (familyOf(choice) !== "codex") { add(choice); continue; }
    const required = choice.model + ":" + choice.options[0].value;
    const accounts = rankedCodex.filter(a => (!a.supports || a.supports.includes(required)) &&
      !unavailable({ ...choice, instanceId: a.instanceId }, exhaustedBuckets));
    const eligible = accounts.some(a => a.identity) ? rankAccounts(accounts, recent, offset) : accounts;
    for (const a of eligible) add({ ...choice, instanceId: a.instanceId });
  }
  return [...result.values()];
}

export function deliveryRouter(runId, parentProviderInstanceId) {
  const ModelOptionSchema = Schema.Struct({ id: Schema.String, value: Schema.String });
  const ModelSpecSchema = Schema.Struct({
    instanceId: Schema.String,
    model: Schema.String,
    options: Schema.optional(Schema.Array(ModelOptionSchema)),
  });
  const RoutePlanSchema = Schema.Struct({
    candidates: Schema.Array(ModelSpecSchema),
    primary: Schema.String,
    capacity: Schema.Array(snapshotSchema()),
  });

  // Rebuilt deterministically from journaled step & agent results on every replay.
  const recentCodex = [];
  const exhaustedBuckets = new Set();
  const runSeed = rotationSeed(runId);

  let lastFallbackFamily = null;
  const fallbackEvents = [];

  function recordCompletion(role, spec) {
    const family = familyOf(spec);
    if (family === "codex") {
      recentCodex.push(spec.instanceId);
    } else if (isBuild(role) || role === "design" || role === "prototype") {
      lastFallbackFamily = family;
    }
  }

  function markFailure(kind, spec) {
    if (kind === "exhausted") exhaustedBuckets.add(bucketKey(spec));
    if (kind === "model") exhaustedBuckets.add(modelKey(spec));
    if (kind === "outage") exhaustedBuckets.add("provider:" + providerKey(spec));
  }

  // A failed writer can leave partial edits in the same checkout.
  const authors = new Set();
  function* stage(stepName, project, role, returns, instructions, opts = {}) {
    const { avoidFamily = null, preferredModel = null, fallbackReason = null } = opts;
    const plan = yield* T3.step(
      `${stepName}-route`,
      { returns: RoutePlanSchema },
      Effect.promise(async () => {
        const settings = await readT3Settings();
        const enabledProviders = enabledProvidersFromSettings(settings);
        const excludedFamilies = opts.excludedFamilies ?? [];
        const rankedCodex = excludedFamilies.includes("codex") || exhaustedBuckets.has("provider:codex")
          ? [] : await delegateAccounts(parentProviderInstanceId, settings);
        const candidates = buildCandidates({
          role, rankedCodex, enabledProviders, exhaustedBuckets, lastFallbackFamily,
          avoidFamily, preferredModel, runSeed, excludedFamilies, recent: recentCodex,
          offset: runSeed,
        });
        const primary = preferredModel ?? routes(role, lastFallbackFamily, avoidFamily, runSeed)
          .find(spec => !excludedFamilies.includes(familyOf(spec)));
        return { candidates, capacity: rankedCodex.map(snapshot), primary: primary?.model ?? "" };
      }),
    );

    if (plan.candidates.length === 0) {
      return yield* T3.stop(
        `No eligible provider meets capacity and author-independence requirements for ${stepName} (${role}). Excluded author/reviewer families: ${(opts.excludedFamilies ?? []).join(", ") || "none"}. Check usage and sign-in status in T3.`,
      );
    }

    const failures = [];
    for (let index = 0; index < plan.candidates.length; index += 1) {
      const candidate = plan.candidates[index];
      if (unavailable(candidate, exhaustedBuckets)) continue;
      // Another attempt may have run for hours since the initial account snapshot.
      if (index > 0 && familyOf(candidate) === "codex" &&
          !(yield* canContinueCodex(stepName + "-retry-" + index, parentProviderInstanceId, candidate.instanceId))) {
        failures.push("GPT fallback account no longer eligible");
        continue;
      }
      if (role === "implement" || role === "advanced") authors.add(familyOf(candidate));
      const attemptName = index === 0 ? stepName : `${stepName}-fallback-${index}`;
      const attempt = yield* T3.agent.try(attemptName, {
        project,
        model: candidate,
        returns,
        brief: instructions,
        timeout: "2 hours",
      });
      if (attempt.outcome === "done") {
        recordCompletion(role, candidate);
        if (
          fallbackReason ||
          index > 0 ||
          candidate.model !== plan.primary || (candidate.instanceId === "antigravity" && familyOf(candidate) === "claude")
        ) {
          fallbackEvents.push({
            step: stepName,
            role,
            selected: labelOf(candidate),
            reason:
              index > 0
                ? failures.join(" | ")
                : (fallbackReason || plan.primary + " primary route unavailable or ineligible"),
          });
        }
        return {
          value: attempt.value,
          thread: attempt.thread,
          model: candidate,
          family: familyOf(candidate),
        };
      }

      const kind = classifyFailure(attempt.reason);
      if (kind === "fatal") {
        return yield* T3.stop(`${stepName} failed on ${labelOf(candidate)}: ${attempt.reason}`);
      }
      markFailure(kind, candidate);
      failures.push(`${labelOf(candidate)}: ${attempt.reason}`);
    }

    return yield* T3.stop(
      `All eligible providers for ${stepName} (${role}) ran out of capacity or failed: ${failures.join(" | ")}`,
    );
  }

  function* continueOrFallback(stepName, project, previous, role, returns, instructions, opts = {}) {
    const {
      forceAlternate = false,
      avoidFamily = null,
      preferredModel = null,
      fallbackReason = null,
    } = opts;
    if (!forceAlternate && previous?.thread && !unavailable(previous.model, exhaustedBuckets) &&
        !opts.excludedFamilies?.includes(previous.family) &&
        (previous.family !== "codex" || (yield* canContinueCodex(stepName, parentProviderInstanceId, previous.model.instanceId)))) {
      if (role === "implement" || role === "advanced") authors.add(previous.family);
      const attempt = yield* T3.agent.try(stepName, {
        thread: previous.thread,
        returns,
        brief: instructions,
        timeout: "2 hours",
      });
      if (attempt.outcome === "done") {
        recordCompletion(role, previous.model);
        return {
          value: attempt.value,
          thread: attempt.thread,
          model: previous.model,
          family: previous.family,
        };
      }
      const kind = classifyFailure(attempt.reason);
      if (kind === "fatal") {
        return yield* T3.stop(`${stepName} failed on ${labelOf(previous.model)}: ${attempt.reason}`);
      }
      markFailure(kind, previous.model);
      return yield* stage(`${stepName}-fallback`, project, role, returns, instructions, {
        ...opts,
        avoidFamily,
        preferredModel,
        fallbackReason: `${labelOf(previous.model)}: ${attempt.reason}`,
      });
    }

    return yield* stage(stepName, project, role, returns, instructions, {
      ...opts,
      avoidFamily,
      preferredModel,
      fallbackReason: fallbackReason || (forceAlternate ? null : "Previous route unavailable"),
    });
  }

  return {
    stage,
    continueOrFallback,
    authors: () => [...authors],
    fallbacks: () => [...fallbackEvents],
  };
}
