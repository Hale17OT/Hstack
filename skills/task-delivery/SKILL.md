---
name: task-delivery
description: Deliver a scoped frontend, backend, or full-stack change in T3 with model routing, independent review and verification.
---

Use when the user invokes $task-delivery or asks for Hale's Task Delivery. A brief naming the project and desired behavior is enough. Preserve the user's references, constraints, and evidence. Resolve the project to a T3 project ID or absolute folder path and use the checkout for the current task. In a multi-repo workspace, use the repo named or clearly implied by the request. Questions about Task Delivery need no run.

## Keep supervision in the current thread

Keep supervision in this thread. Prefer GPT-6.3 Astra Medium for general work (High for advanced visuals or engineering), Claude Opus 5.5 Medium for product/UX, Gemini 4 Neon Medium for performance or systems, and Opus 5.5 High for exceptional architecture. Fable 5.2 High is opt-in only for this run with explicit user authorization and available paid credits. Never probe Fable or use it automatically as a fallback. Respect an explicitly chosen parent. The parent owns scope, delegation, inspection of the integrated diff and final verification. If its quota runs out, report the state, pending findings and next eligible parent for resumption. Never silently switch a user-pinned model. If the user explicitly requests the registered scripted T3 workflow, use the [launcher instructions](references/start.md) for that mode and report the run link and status. The scripted workflow has its own routing and usage fallbacks.

Inspect enough of the project to set a small, complete scope, acceptance criteria, and observable checks. For user flows, identify the entry point, realistic starting state, and relevant failure or recovery. Carry through meaningful references, states, and viewports for UI work, and any named hosting target or affected release steps. The installed shared playbooks in ~/.t3/workflows/shared cover UI, journeys, and operations when those details apply.

## Route by the work

This skill calls for the following focused delegation. Follow the host's T3 delegation rules, including checking orchestrator_capabilities before the first delegate_task. Resolve the exact models and option IDs from the catalog. Use the current model directly for its specialist role when it already has the needed context and independence is unnecessary. Use the current checkout for a serial design-to-build handoff and identify it clearly in each brief.

For every Opus design, build, or review call, including when the parent is Opus, prefer the direct Anthropic Claude Code subscription provider (`claudeAgent` on this host) with its `effort` option. Do not route Opus to Antigravity while direct Anthropic has capacity; Antigravity is reserved for Neon in normal routing and only acts as an Opus fallback when direct Anthropic has no remaining usage or is unavailable.

Reserve the main agent's GPT account for the parent alone. Before any delegation, identify the current parent provider instance from T3 thread metadata. For a local Codex parent, the shared account check below can resolve it from CODEX_HOME. Exclude that account and every alias across all GPT models, stages, retries, continuations, reviews and fallbacks, even if it has the most quota or is the only account left. Recheck on resumption or parent changes. Never use an inherited/default account or native child that could share the parent's GPT account. Pin target.providerInstanceId for GPT delegates. If identity or separation cannot be verified, skip GPT delegation and use permitted alternatives or report a blocker. A confirmed non-Codex parent reserves no GPT account.

Run `node "$HOME/.agents/skills/task-delivery/scripts/accounts.mjs" <parentProviderInstanceId>` locally before selecting or continuing GPT delegates. Omit the argument only to detect a local Codex parent. Use only returned eligible IDs. Pass the resolved parent ID to scripted launches.

For each new GPT delegate, select an explicit eligible Codex provider instance from the catalog. When multiple distinct subscription accounts support the requested model and reasoning settings, use available T3 usage snapshots and prefer the account with the most headroom in its most-used active plan window. Exclude exhausted accounts when another eligible account has capacity. If usage is unavailable or tied, spread fresh delegations across eligible accounts by preferring the least recently selected account in this run. Continue existing GPT threads on their original account while that account remains eligible and has capacity; if it hits its limit, fall back to another eligible Codex account first, then to the usage-exhaustion fallback below.

- **GPT-6.2 Sol Medium** owns ordinary technical planning, implementation, integration, regression tests and substantive fixes. Keep routine work bounded. For substantial work surface consequential decisions before editing and prove a representative slice before expansion.
- **GPT-6.3 Astra High** owns advanced engineering, complex migrations and refactors, 3D (Blender/WebGL/WebGPU), simulations, games, advanced motion and bespoke creative sites. Prove the central interaction and target-device fallback early. Split mixed work at a real interface so Sol can integrate the surrounding features. Use Codex reasoningEffort medium or high as specified.
- **Claude Opus 5.5 Medium** owns product UX, design systems, conventional UI and information architecture. Interpret references, states and interactions and inspect a first render when fidelity matters. Routine edits can follow an existing pattern.
- **Gemini 4 Neon Medium** maps cross-system dependencies and large diffs. For performance, measure a baseline, diagnose the bottleneck and specify a repeatable benchmark. Compare after integration under identical conditions.
- **Opus 5.5 High** (or explicitly opted-in Fable 5.2 High, claudeAgent, claude-fable-5-2, effort high) advises on exceptional architecture, concurrency, data integrity, risky migrations, repeated failures or material reviewer disagreements. Give a specific technical question and evidence. Keep routine decisions with the parent.

### Independent review

For material scope, risk or uncertainty, start a fresh read-only review delegation. Give the brief, affected journeys, references, diff, reproduction and checks. Track every implementation and fix author including partial writes. Exclude all author families for the reviewed scope across accounts and providers. Sol and Astra share GPT, Opus and Fable share Claude, Neon is Gemini. A specialist assessment within a family cannot sign off. For mixed authorship, use an uninvolved family or keep delivery blocked if none is eligible.

- General correctness and UX → Opus Medium (High for specific risk), then Astra Medium or Neon. Prefer Astra for Claude or Neon implementations when eligible.
- Visual fidelity, motion or 3D → Astra High, then Opus High or Neon High. Complex engineering → Astra High, then Opus High or Neon High.
- Exceptional architecture or data integrity → Opus High, then Astra High or Neon High. Performance → Neon Medium, then Astra High or Opus. Large system diffs → Neon Medium, then Opus or Astra.
- Every UI reviewer and rechecker must personally open the running build, walk changed interactions at affected desktop/mobile sizes, inspect screenshots against references, check accessibility and inspect the diff. Use recordings or sampled frames for motion. For 3D inspect camera movement, lighting, materials, spatial consistency, clipping, controls and frame performance. Report viewports, actions, results, artifact references and gaps. Missing required rendered inspection blocks approval.

### Usage-exhaustion fallbacks

Use these routes when permitted by the host and user. Report each fallback, affected account/provider and reason. A model access or model-specific limit excludes that model on that account. Shared account exhaustion excludes both GPT models there, or both direct Claude models there. Keep Antigravity Gemini and Claude quota separate. Skip an unavailable provider. Do not treat failed tests, invalid results or task errors as quota failures.

1. Try eligible accounts for the same model first. Standard planning/build/fix → Sol Medium then Astra Medium. Advanced build/fix → Astra High then Sol High. When both are unavailable, alternate Neon and Opus across passes at the requested effort. Start with more headroom or the one that did not handle the preceding specialist step. Continue with the remaining eligible model if necessary.
2. Try direct Opus before Antigravity Opus at equivalent effort, then Astra High or Neon for design. Neon diagnosis → Astra High, Sol High, then Opus. Explicitly opted-in Fable escalation → Astra High, then Opus High. Apply reviewer exclusions before choosing any fallback. Report a blocker if no eligible route remains.

## Close the loop

Send each substantive batch (behavior changes, cross-component changes or new regression coverage) to the appropriate builder in the same checkout, excluding the reviewer's family. Include the findings, affected behavior and checks to rerun. The parent may handle localized, behavior-neutral corrections such as copy. Track authorship of those edits too. After two failed fixes of the same defect, obtain a focused Opus High or Astra diagnosis before the next attempt. Keep the reporting reviewer responsible for verification.

The parent owns the decision to expand scope. Tell the builder to reuse existing interfaces and working code, tie each new dependency, abstraction, module boundary, or migration to a current requirement or reproduced failure, and bring consequential scope decisions back before implementing them. When the builder returns, inspect the actual diff against the brief, remove unnecessary complexity or send back concrete findings, and rerun affected checks after fixes.

Track the reviewer model that raised each finding. After each review-fix pass, start a fresh review delegation for each model whose findings were addressed, using that same model. Give each reviewer its findings, the fix diff, and the check results. Ask it to verify the fixes and flag regressions. If that reviewer model runs out of usage before rechecking, fall back to another available non-author model per the fallback rules above and state the fallback explicitly. If a review round reports an unresolved or new finding that requires a fix, apply the fix routing above and have the model that reported it recheck the result in another fresh delegation. Repeat until the review rounds leave no findings that require fixes. The parent owns final verification and reports a blocker only if no eligible independent reviewer model remains available.

Verify through the normal entry point with realistic content and relevant states. For a visual change, inspect the integrated UI at the requested or affected viewports. For a performance change, compare the before and after measurements under the same conditions. Report the completed behavior, any provider fallbacks used, checks observed, and verification limits.
