import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
const root = process.env.T3CODE_HOME || join(homedir(), ".t3");
const { delegateAccounts, readT3Settings, enabledCodexProviderIds } =
  await import(pathToFileURL(join(root, "workflows/shared/codex-routing.ts")));
const settings = await readT3Settings();
const normalize = p => process.platform === "win32" ? resolve(p).toLowerCase() : resolve(p);
const matches = enabledCodexProviderIds(settings).filter(id => {
  const cfg = settings.providerInstances[id].config ?? {};
  return process.env.CODEX_HOME && normalize(process.env.CODEX_HOME) ===
    normalize(cfg.shadowHomePath || cfg.homePath || join(homedir(), ".codex"));
});
const parentProviderInstanceId = process.argv[2] || (matches.length === 1 ? matches[0] : "unknown");
const accounts = await delegateAccounts(parentProviderInstanceId, settings);
console.log(JSON.stringify({parentProviderInstanceId, eligible: accounts
  .filter(a => a.used === null || a.used < 100).map(a => a.instanceId)}));
