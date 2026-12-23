// Colour in Studio identifies a model family and nothing else.
export const families = {
  sol: "Sol",
  astra: "Astra",
  opus: "Opus",
  neon: "Neon",
  other: "Other",
};

export function family(model) {
  return (
    /(?:^|[-/])(sol|astra|opus|neon)(?=$|[-.])/i
      .exec(model ?? "")?.[1]
      .toLowerCase() ?? "other"
  );
}

export function modelLabel(model) {
  if (typeof model !== "string" || !model) return null;
  const name = model.split("/").at(-1);
  const pretty = name
    .replace(/^gpt-([\d.]+)-(.+)$/i, "$2 $1")
    .replace(/^claude-([a-z]+)-(\d+)-(\d+)$/i, "$1 $2.$3")
    // Antigravity adds the effort level to the model ID.
    .replace(/^gemini-([\d.]+)-(.+?)(?:-(?:low|medium|high))?$/i, "$2 $1");
  return pretty === name && /^gpt-/i.test(name)
    ? name.toUpperCase()
    : pretty.replace(/^./, (c) => c.toUpperCase());
}

export function modelName(step) {
  return (
    modelLabel(step.model) ||
    (step.kind === "agent" || !step.kind
      ? "Model not recorded"
      : step.kind.replace(/^./, (c) => c.toUpperCase()))
  );
}

// Provider IDs are readable only when T3 has no display name for them.
export function accountName(id, accounts = {}) {
  if (!id) return null;
  return (
    accounts[id]?.name ??
    { claudeAgent: "Claude", antigravity: "Antigravity", codex: "Codex" }[id] ??
    id.replace(/^codex_(\d+)$/, "Codex Account $1")
  );
}
