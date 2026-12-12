import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { rankAccounts, readCodexAccounts } from "./codex-routing.ts";

const t3Home = process.env.T3CODE_HOME || join(homedir(), ".t3");
const defaultCodexProviderIds = [];

async function readSettings() {
  return JSON.parse(
    (await readFile(join(t3Home, "userdata", "settings.json"), "utf8")).replace(/^\uFEFF/, ""),
  );
}

function enabledCodexIdsFromSettings(settings) {
  const instances = settings?.providerInstances ?? {};
  const ordered = [];
  for (const id of defaultCodexProviderIds) {
    const entry = instances[id];
    if (entry?.enabled && entry.driver === "codex") ordered.push(id);
  }
  for (const [id, entry] of Object.entries(instances)) {
    if (!ordered.includes(id) && entry?.enabled && entry.driver === "codex") {
      ordered.push(id);
    }
  }
  return ordered;
}

export const MODELS = {
  solRoutine: { model: "gpt-6.1-sol" },
  solMedium: { model: "gpt-6.2-sol", options: [{ id: "reasoningEffort", value: "medium" }] },
  solHigh: { model: "gpt-6.2-sol", options: [{ id: "reasoningEffort", value: "high" }] },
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
    model: "claude-opus-5-5",
    options: [{ id: "effort", value: "medium" }],
  },
  opusHigh: {
    instanceId: "claudeAgent",
    model: "claude-opus-5-5",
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
  sonnetAntigravity: {
    instanceId: "antigravity",
    model: "claude-sonnet-5-5",
    options: [{ id: "thought_level", value: "medium" }],
  },
};

export function familyOf(spec) {
  if (!spec?.model) return "unknown";
  if (spec.model.startsWith("gpt-")) return "codex";
  if (spec.model.startsWith("gemini-")) return "neon";
  if (spec.model.startsWith("claude-opus")) return "opus";
  if (spec.model.startsWith("claude-sonnet")) return "sonnet";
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

function expandCodex(baseSpec, rankedCodex) {
  return rankedCodex.map((account) => ({
    instanceId: account.instanceId,
    model: baseSpec.model,
    ...(baseSpec.options ? { options: baseSpec.options } : {}),
  }));
}

function alternatingBuildFallbacks({ lastFallbackFamily, avoidFamily, runSeed, fallbackTurn }) {
  let neonFirst;
  if (lastFallbackFamily === "neon") {
    neonFirst = false;
  } else if (lastFallbackFamily === "opus") {
    neonFirst = true;
  } else if (avoidFamily === "opus") {
    neonFirst = true;
  } else if (avoidFamily === "neon") {
    neonFirst = false;
  } else {
    neonFirst = (runSeed + fallbackTurn) % 2 === 0;
  }
  return neonFirst
    ? [MODELS.neonMedium, MODELS.opusMedium, MODELS.opusAntigravityMedium]
    : [MODELS.opusMedium, MODELS.neonMedium, MODELS.opusAntigravityMedium];
}

export function buildCandidates({
  role,
  rankedCodex = [],
  enabledProviders = null,
  exhaustedBuckets = new Set(),
  lastFallbackFamily = null,
  avoidFamily = null,
  preferredModel = null,
  runSeed = 0,
  fallbackTurn = 0,
}) {
  const isReview = role.startsWith("review-");
  const raw = [];

  if (preferredModel?.instanceId) {
    raw.push(preferredModel);
  }

  switch (role) {
    case "routine":
      raw.push(...expandCodex(MODELS.solRoutine, rankedCodex));
      raw.push(...expandCodex(MODELS.solMedium, rankedCodex));
      raw.push(...alternatingBuildFallbacks({ lastFallbackFamily, avoidFamily, runSeed, fallbackTurn }));
      break;

    case "implement":
      raw.push(...expandCodex(MODELS.solMedium, rankedCodex));
      raw.push(...alternatingBuildFallbacks({ lastFallbackFamily, avoidFamily, runSeed, fallbackTurn }));
      break;

    case "plan":
      raw.push(
        MODELS.sonnetAntigravity,
        MODELS.neonMedium,
        MODELS.opusMedium,
        ...expandCodex(MODELS.solMedium, rankedCodex),
        MODELS.opusAntigravityMedium,
      );
      break;

    case "design":
      raw.push(
        MODELS.opusMedium,
        MODELS.opusAntigravityMedium,
        MODELS.neonMedium,
        ...expandCodex(MODELS.solMedium, rankedCodex),
      );
      break;

    case "review-opus":
      raw.push(
        MODELS.opusMedium,
        MODELS.opusAntigravityMedium,
        MODELS.neonMedium,
        ...expandCodex(MODELS.solHigh, rankedCodex),
        MODELS.sonnetAntigravity,
      );
      break;

    case "review-opus-high":
      raw.push(
        MODELS.opusHigh,
        MODELS.opusAntigravityHigh,
        MODELS.neonHigh,
        ...expandCodex(MODELS.solHigh, rankedCodex),
      );
      break;

    case "review-neon":
      raw.push(
        MODELS.neonMedium,
        MODELS.opusMedium,
        MODELS.opusAntigravityMedium,
        ...expandCodex(MODELS.solHigh, rankedCodex),
      );
      break;

    case "review-sonnet":
      raw.push(
        MODELS.sonnetAntigravity,
        MODELS.opusMedium,
        MODELS.opusAntigravityMedium,
        MODELS.neonMedium,
        ...expandCodex(MODELS.solHigh, rankedCodex),
      );
      break;

    case "review-codex":
      raw.push(
        ...expandCodex(MODELS.solRoutine, rankedCodex),
        ...expandCodex(MODELS.solHigh, rankedCodex),
        MODELS.opusMedium,
        MODELS.neonMedium,
        MODELS.opusAntigravityMedium,
      );
      break;

    default:
      throw new Error(`Unknown delivery routing role: ${role}`);
  }

  const seen = new Set();
  const filtered = [];
  for (const spec of raw) {
    if (!spec?.instanceId || !spec?.model) continue;
    const key = specKey(spec);
    if (seen.has(key)) continue;
    if (enabledProviders && !enabledProviders.has(spec.instanceId)) continue;
    if (exhaustedBuckets.has(bucketKey(spec))) continue;
    if (isReview && avoidFamily && familyOf(spec) === avoidFamily) continue;
    seen.add(key);
    filtered.push(spec);
  }
  return filtered;
}

export function roleUsesCodex(role) {
  return role === "routine" || role === "implement" || role === "plan" || role === "design" || role.startsWith("review-");
}

function codexProbeTarget(role) {
  if (role === "routine" || role === "review-codex") {
    return { model: "gpt-6.1-sol", effort: undefined };
  }
  if (role.startsWith("review-")) {
    return { model: "gpt-6.2-sol", effort: "high" };
  }
  return { model: "gpt-6.2-sol", effort: "medium" };
}

export function deliveryRouter(runId) {
  const ModelOptionSchema = Schema.Struct({ id: Schema.String, value: Schema.String });
  const ModelSpecSchema = Schema.Struct({
    instanceId: Schema.String,
    model: Schema.String,
    options: Schema.optional(Schema.Array(ModelOptionSchema)),
  });
  const RoutePlanSchema = Schema.Struct({
    candidates: Schema.Array(ModelSpecSchema),
    codexAvailable: Schema.Boolean,
  });

  // Rebuilt deterministically from journaled step & agent results on every replay.
  const recentCodex = [];
  const exhaustedBuckets = new Set();
  const runSeed = [...runId].reduce((sum, character) => sum + character.charCodeAt(0), 0);
  let fallbackTurn = 0;
  let lastFallbackFamily = null;
  const fallbackEvents = [];

  function recordCompletion(role, spec) {
    const family = familyOf(spec);
    if (family === "codex") {
      recentCodex.push(spec.instanceId);
    } else if (role === "implement" || role === "routine") {
      fallbackTurn += 1;
      lastFallbackFamily = family;
    }
  }

  function* stage(stepName, project, role, returns, instructions, opts = {}) {
    const { avoidFamily = null, preferredModel = null, fallbackReason = null } = opts;
    const plan = yield* T3.step(
      `${stepName}-route`,
      { returns: RoutePlanSchema },
      Effect.promise(async () => {
        const settings = await readSettings();
        const enabledProviders = enabledProvidersFromSettings(settings);
        const codexIds = enabledCodexIdsFromSettings(settings);
        const excludedCodex = new Set(
          codexIds.filter((id) => exhaustedBuckets.has(`codex:${id}`)),
        );
        let rankedCodex = [];
        if (roleUsesCodex(role) && codexIds.some((id) => !excludedCodex.has(id))) {
          const target = codexProbeTarget(role);
          const accounts = (await readCodexAccounts(target.model, target.effort)).filter(
            (account) => !excludedCodex.has(account.instanceId),
          );
          rankedCodex = rankAccounts(accounts, recentCodex, runSeed % Math.max(codexIds.length, 1));
        }
        const candidates = buildCandidates({
          role,
          rankedCodex,
          enabledProviders,
          exhaustedBuckets,
          lastFallbackFamily,
          avoidFamily,
          preferredModel,
          runSeed,
          fallbackTurn,
        });
        return { candidates, codexAvailable: rankedCodex.length > 0 };
      }),
    );

    if (plan.candidates.length === 0) {
      return yield* T3.stop(
        `No eligible provider has remaining capacity for ${stepName} (${role}). Check account usage and sign-in status in T3.`,
      );
    }

    const failures = [];
    for (let index = 0; index < plan.candidates.length; index += 1) {
      const candidate = plan.candidates[index];
      if (exhaustedBuckets.has(bucketKey(candidate))) continue;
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
          ((role === "implement" || role === "routine") && !plan.codexAvailable)
        ) {
          fallbackEvents.push({
            step: stepName,
            role,
            selected: labelOf(candidate),
            reason:
              index > 0
                ? failures[failures.length - 1]
                : (fallbackReason || "All Codex accounts exhausted"),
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
      if (kind === "exhausted") {
        exhaustedBuckets.add(bucketKey(candidate));
      }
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
    const prevBucket = previous?.model ? bucketKey(previous.model) : null;
    if (!forceAlternate && previous?.thread && (!prevBucket || !exhaustedBuckets.has(prevBucket))) {
      const attempt = yield* T3.agent.try(stepName, {
        thread: previous.thread,
        returns,
        brief: instructions,
        timeout: "2 hours",
      });
      if (attempt.outcome === "done") {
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
      if (kind === "exhausted" && prevBucket) {
        exhaustedBuckets.add(prevBucket);
      }
      return yield* stage(`${stepName}-fallback`, project, role, returns, instructions, {
        avoidFamily,
        preferredModel,
        fallbackReason: `${labelOf(previous.model)}: ${attempt.reason}`,
      });
    }

    return yield* stage(stepName, project, role, returns, instructions, {
      avoidFamily,
      preferredModel,
      fallbackReason:
        fallbackReason ||
        (forceAlternate
          ? `Alternating implementation turn after ${labelOf(previous.model)}`
          : prevBucket
            ? `${labelOf(previous.model)} exhausted earlier in run`
            : null),
    });
  }

  return {
    stage,
    continueOrFallback,
    fallbacks: () => [...fallbackEvents],
  };
}
