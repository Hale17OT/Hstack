import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";

const defaultProviderIds = [];
const home = homedir();
const t3Home = process.env.T3CODE_HOME || join(home, ".t3");
const clientName = "T3 Code";

export async function readT3Settings() {
  return JSON.parse(
    (await readFile(join(t3Home, "userdata", "settings.json"), "utf8")).replace(/^\uFEFF/, ""),
  );
}

export function enabledCodexProviderIds(settings) {
  const instances = settings?.providerInstances ?? {};
  const ordered = [];
  for (const id of defaultProviderIds) {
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

function codexExecutable() {
  if (process.platform !== "win32") return "codex";
  const platformPackage = process.arch === "arm64" ? "arm64" : "x64";
  const target = process.arch === "arm64" ? "aarch64" : "x86_64";
  const npmBinary = join(process.env.APPDATA || join(home, "AppData", "Roaming"),
    "npm", "node_modules", "@openai", "codex", "node_modules", "@openai",
    `codex-win32-${platformPackage}`, "vendor", `${target}-pc-windows-msvc`, "bin", "codex.exe");
  return existsSync(npmBinary) ? npmBinary : "codex.exe";
}

async function probe(config, model, effort) {
  const codexHome = config.shadowHomePath || config.homePath || join(home, ".codex");
  const child = spawn(config.binaryPath || codexExecutable(), ["app-server"], {
    env: { ...process.env, CODEX_HOME: codexHome, CODEX_INTERNAL_ORIGINATOR_OVERRIDE: clientName },
    stdio: ["pipe", "pipe", "ignore"],
    windowsHide: true,
  });
  const lines = createInterface({ input: child.stdout });
  const pending = new Map();
  let sequence = 0;
  const fail = () => {
    for (const { reject } of pending.values()) reject(new Error("Codex usage probe ended"));
    pending.clear();
  };
  child.on("error", fail);
  child.stdin.on("error", fail);
  child.on("close", fail);
  lines.on("line", (line) => {
    let frame;
    try { frame = JSON.parse(line); } catch { return; }
    const reply = pending.get(frame.id);
    if (!reply) return;
    pending.delete(frame.id);
    if (frame.error) reply.reject(new Error("Codex usage probe request failed"));
    else reply.resolve(frame.result);
  });

  function request(method, params) {
    return new Promise((resolve, reject) => {
      const id = ++sequence;
      pending.set(id, { resolve, reject });
      child.stdin.write(JSON.stringify({ id, method, params }) + "\n");
    });
  }

  const deadline = setTimeout(fail, 8000);
  try {
    await request("initialize", { clientInfo: { name: clientName, version: "1.0.0" } });
    child.stdin.write(JSON.stringify({ method: "initialized" }) + "\n");
    const [identity, catalog, usage] = await Promise.all([
      request("account/read", { refreshToken: false }),
      request("model/list", { limit: 100 }),
      request("account/rateLimits/read", null).catch(() => null),
    ]);
    const account = identity.account;
    if (account?.type !== "chatgpt" || !account.email) return null;
    const available = catalog.data.find((entry) => entry.model === model);
    if (model && (!available || (effort && !available.supportedReasoningEfforts?.some(
      (option) => option.reasoningEffort === effort,
    )))) return null;
    const limits = usage?.rateLimitsByLimitId?.codex ?? usage?.rateLimits;
    const now = Date.now() / 1000;
    const windows = [limits?.primary, limits?.secondary].filter((window) =>
      Number.isFinite(window?.usedPercent) && (!window.resetsAt || window.resetsAt > now));
    return {
      // A single catalog read covers all candidate models for this account.
      ...(!model ? { supports: catalog.data.flatMap(entry =>
        (entry.supportedReasoningEfforts ?? []).map(option =>
          entry.model + ":" + option.reasoningEffort)) } : {}),
      identity: account.email.trim().toLowerCase(),
      used: windows.length ? Math.max(...windows.map((window) => window.usedPercent)) : null,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(deadline);
    lines.close();
    child.kill();
  }
}

export function rankAccounts(accounts, recent, offset, excluded = new Set()) {
  const count = Math.max(accounts.length, defaultProviderIds.length, 1);
  const identities = new Map(accounts.map((account) => [account.instanceId, account.identity]));
  const recentIdentities = recent.map((instanceId) => identities.get(instanceId));
  return accounts
    .filter((account) => !excluded.has(account.instanceId) && (account.used === null || account.used < 100))
    .sort((a, b) =>
      (a.used ?? 100) - (b.used ?? 100) ||
      recentIdentities.lastIndexOf(a.identity) - recentIdentities.lastIndexOf(b.identity) ||
      (a.index - offset + count) % count -
      (b.index - offset + count) % count)
    .filter((account, index, ranked) =>
      ranked.findIndex((candidate) => candidate.identity === account.identity) === index);
}

export async function readCodexAccounts(model, effort, settingsOverride = null) {
  const settings = settingsOverride ?? await readT3Settings();
  const providerIds = enabledCodexProviderIds(settings);
  const accounts = await Promise.all(providerIds.map(async (instanceId, index) => {
    const entry = settings.providerInstances?.[instanceId];
    if (!entry?.enabled || entry.driver !== "codex") return null;
    const result = await probe(entry.config ?? {}, model, effort);
    return result && { ...result, index, instanceId };
  }));
  return accounts.filter(Boolean);
}

// Resolve identity before model, effort or quota filtering. A second instance
// can be signed into the same account. Never persist email in workflow steps.
export async function delegateAccounts(parentProviderInstanceId, settings = null) {
  settings ??= await readT3Settings();
  const parent = settings.providerInstances?.[parentProviderInstanceId];
  if (!parent?.driver || !parent.enabled) return [];
  const accounts = await readCodexAccounts(null, null, settings);
  if (parent.driver !== "codex") return accounts;
  const reserved = accounts.find(a => a.instanceId === parentProviderInstanceId)?.identity;
  if (!reserved) return [];
  return accounts.filter(a => a.identity && a.identity !== reserved && a.instanceId !== parentProviderInstanceId);
}

export function* canContinueCodex(name, parentProviderInstanceId, instanceId) {
  return yield* T3.step(name + "-check-account", { returns: Schema.Boolean },
    Effect.promise(async () => (await delegateAccounts(parentProviderInstanceId))
      .some(a => a.instanceId === instanceId)));
}

export function codexRouter(runId, parentProviderInstanceId) {
  // Each replay rebuilds recency from the stored selections in stage order.
  const recent = [];
  const offset = [...runId].reduce((sum, character) => sum + character.charCodeAt(0), 0) %
    defaultProviderIds.length;
  return function* select(name, model) {
    const effort = model.options?.find((option) => option.id === "reasoningEffort")?.value;
    const instanceId = yield* T3.step(`${name}-codex-account`, {
      returns: Schema.NullOr(Schema.String),
    }, Effect.promise(async () => {
      const accounts = (await delegateAccounts(parentProviderInstanceId))
        .filter(a => a.supports.includes(model.model + ":" + effort));
      return rankAccounts(accounts, recent, offset)[0]?.instanceId ?? null;
    }));
    if (instanceId === null) {
      return yield* T3.stop(`No eligible Codex subscription has capacity for ${model.model}. Check the account usage and sign-in status in T3.`);
    }
    recent.push(instanceId);
    return { ...model, instanceId };
  };
}
