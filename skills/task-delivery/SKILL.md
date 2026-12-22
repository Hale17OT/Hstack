---
name: task-delivery
description: Deliver a scoped frontend, backend, or full-stack change in T3 with model routing, independent review and verification.
---

Use when the user invokes $task-delivery or asks for Hale's Task Delivery. A brief naming the project and desired behavior is enough. Preserve the user's references, constraints, and evidence. Resolve the project to a T3 project ID or absolute folder path and use the checkout for the current task. In a multi-repo workspace, use the repo named or clearly implied by the request. Questions about Task Delivery need no run.

## Keep supervision in the current thread

Keep supervision in this thread. Prefer Claude Opus 5.6 Medium. If Claude is unavailable, use GPT-6.3 Astra Medium. Respect an explicitly chosen parent. Fable 5.2 is outside this routing. Never probe it or fall back to it. The parent owns scope, delegation, inspection of the integrated diff and final verification. If its quota runs out, report the state, pending findings and next eligible parent for resumption. Never silently switch a user-pinned model. If the user explicitly requests the registered scripted T3 workflow, use the [launcher instructions](references/start.md) for that mode and report the run link and status. The scripted workflow has its own routing and usage fallbacks.

Inspect enough of the project to set a small, complete scope, acceptance criteria, and observable checks. For user flows, identify the entry point, realistic starting state, and relevant failure or recovery. Carry through meaningful references, states, and viewports for UI work, and any named hosting target or affected release steps. The installed shared playbooks in ~/.t3/workflows/shared cover UI, journeys, and operations when those details apply.

## Route by the work

This skill calls for the following focused delegation. Follow the host's T3 delegation rules, including checking orchestrator_capabilities before the first delegate_task. Resolve the exact models and option IDs from the catalog. Use the current model directly for its specialist role when it already has the needed context and independence is unnecessary. Use the current checkout for a serial design-to-build handoff and identify it clearly in each brief.

For every Opus design, build, or review call, including when the parent is Opus, prefer the direct Anthropic Claude Code subscription provider (`claudeAgent` on this host) with its `effort` option. Do not route Opus to Antigravity while direct Anthropic has capacity; Antigravity is reserved for Neon in normal routing. It has no Opus 5.6, so its Opus 5.5 is only a fallback when direct Anthropic has no remaining usage or is unavailable. All direct Claude work shares one subscription. Keep Claude out of routine building, send complete batches for review and use High only where this skill calls for it.

Reserve the main agent's GPT account for the parent alone. Before any delegation, identify the current parent provider instance from T3 thread metadata. For a local Codex parent, the shared account check below can resolve it from CODEX_HOME. Exclude that account and every alias across all GPT models, stages, retries, continuations, reviews and fallbacks, even if it has the most quota or is the only account left. Recheck on resumption or parent changes. Never use an inherited/default account or native child that could share the parent's GPT account. Pin target.providerInstanceId for GPT delegates. If identity or separation cannot be verified, skip GPT delegation and use permitted alternatives or report a blocker. A confirmed non-Codex parent reserves no GPT account.

Before each GPT delegation or continuation, run `node "$HOME/.agents/skills/task-delivery/scripts/accounts.mjs" <parentProviderInstanceId> <modelId> <effort> <runId> [recentProviderIds...]`. Use the same thread or run ID throughout. Pass previously selected GPT provider IDs oldest first, including repeats. Pin `target.providerInstanceId` to the first ID in `eligible` for fresh work, skipping failed accounts on retries. Keep a continuation on its original eligible account. Never infer eligibility from `capacity`, which includes exhausted accounts. An empty list blocks GPT delegation. Run the command without arguments only for local parent discovery. Pass the resolved parent ID to scripted launches.

The selector ranks the tightest active window first by remaining capacity, highest to lowest. Ties favor the least recently selected account and then rotate by run ID. If a delegate hits its limit, try another eligible Codex account first, then follow the usage-exhaustion fallback below.

- **Gemini 4 Neon Medium** investigates the code before planning on every substantial task, and maps cross-system dependencies and large diffs. Have it trace entry points, callers, data flow, state ownership, reusable patterns and tests, citing files and symbols. Skip this for a routine edit.
- **GPT-6.3 Astra Medium** owns technical planning before building starts. Give it Neon's code map, the scope, acceptance criteria and evidence, and get an approach, risks and verification steps back. Skip a separate plan for a routine edit that follows an existing pattern.
- **GPT-6.2 Sol High** owns ordinary implementation, integration, regression tests and substantive fixes. Keep routine work bounded. For substantial work surface consequential decisions before editing and prove a representative slice before expansion.
- **GPT-6.3 Astra High** owns advanced engineering, complex migrations and refactors, 3D (Blender/WebGL/WebGPU), simulations, games, advanced motion and bespoke creative sites. Prove the central interaction and target-device fallback early. Split mixed work at a real interface so Sol can integrate the surrounding features. Use Codex reasoningEffort medium or high as specified.
- **Claude Opus 5.6 Medium** owns UX flows and information architecture: screens, steps, navigation, states and recovery.
- **GPT-6.3 Astra High with an Opus 5.6 Medium critique** owns visual UI design. Astra interprets the references and creates the design. A fresh Opus delegate critiques it once for usability, missing states, accessibility and fit to the brief. Astra then revises once and explains any finding it rejects. Routine edits can follow an existing pattern.
- **Claude Opus 5.6 Medium** diagnoses failures, stubborn bugs and slowness. For performance, measure a baseline, isolate the bottleneck and specify a repeatable benchmark. Compare after integration under identical conditions.
- **Claude Opus 5.6 High** advises on exceptional architecture, concurrency, data integrity, risky migrations, repeated failures or material reviewer disagreements. Give a specific technical question and evidence. Keep routine decisions with the parent.

### Independent review

For material scope, risk or uncertainty, start a fresh read-only review delegation. Give the brief, affected journeys, references, diff, reproduction and checks. Track every implementation and fix author including partial writes. Exclude all author families for the reviewed scope across accounts and providers. Sol and Astra share GPT, all Claude models share Claude, Neon is Gemini. A specialist assessment within a family cannot sign off. For mixed authorship, use an uninvolved family or keep delivery blocked if none is eligible.

- Ordinary code written by GPT → Opus 5.6 Medium, then Neon High.
- Risky code written by GPT (specific risk, complex engineering, exceptional architecture or data integrity) → Neon High when the change has no UI, then Opus 5.6 High. With UI, Opus 5.6 High first, then Neon High.
- Code written by Claude → GPT-6.2 Sol High, or Neon High for the same risks. Then the other of the two, then Astra High.
- Code written by Neon → Opus 5.6 at the same efforts, then Sol High.
- Running UI, visual fidelity, motion or 3D → Opus 5.6 High, then Astra High when no GPT model built it, then Neon High. One Opus High pass can cover both the code and the UI.
- Performance → Neon Medium, then Astra High or Opus. Large system diffs → Neon Medium, then Opus or Astra.
- Every UI reviewer and rechecker must personally open the running build, walk changed interactions at affected desktop/mobile sizes, inspect screenshots against references, check accessibility and inspect the diff. Use recordings or sampled frames for motion. For 3D inspect camera movement, lighting, materials, spatial consistency, clipping, controls and frame performance. Report viewports, actions, results, artifact references and gaps. Missing required rendered inspection blocks approval.

### Usage-exhaustion fallbacks

Use these routes when permitted by the host and user. Report each fallback, affected account/provider and reason. A model access or model-specific limit excludes that model on that account. Shared account exhaustion excludes both GPT models there, or every direct Claude model. Keep Antigravity Gemini and Claude quota separate. Skip an unavailable provider. Do not treat failed tests, invalid results or task errors as quota failures.

1. Try eligible accounts for the same model first. Planning → Astra Medium then Sol High. Standard build/fix → Sol High then Astra Medium. Advanced build/fix → Astra High then Sol High. When both are unavailable, alternate Neon and Opus across passes at the requested effort. Start with more headroom or the one that did not handle the preceding specialist step. Continue with the remaining eligible model if necessary.
2. Try direct Opus 5.6 before Antigravity Opus 5.5 at equivalent effort. Visual design → Astra High, Opus, then Neon High, with the critique from a family that did not design it. UX flows → Opus, Astra High, then Neon High. Diagnosis → Opus, Astra High, Sol High, then Neon Medium. System mapping → Neon Medium, Astra High, Sol High, then Opus. Escalation → Opus High, Astra High, then Neon High. Apply reviewer exclusions before choosing any fallback. Report a blocker if no eligible route remains.

## Close the loop

The parent confirms each review finding against the code, the running behavior or a reproduction before sending it for a fix. Record rejected findings with the evidence and give them to the recheck reviewer. Never start a fix round for an unconfirmed finding.

Send each substantive batch (behavior changes, cross-component changes or new regression coverage) to the appropriate builder in the same checkout, excluding the reviewer's family. Include the findings, affected behavior and checks to rerun. The parent may handle localized, behavior-neutral corrections such as copy. Track authorship of those edits too. After two failed fixes of the same defect, obtain a focused Opus 5.6 High diagnosis (Astra High if unavailable) before the next attempt. Keep the reporting reviewer responsible for verification.

The parent owns the decision to expand scope. Tell the builder to reuse existing interfaces and working code, tie each new dependency, abstraction, module boundary, or migration to a current requirement or reproduced failure, and bring consequential scope decisions back before implementing them. When the builder returns, inspect the actual diff against the brief, remove unnecessary complexity or send back concrete findings, and rerun affected checks after fixes.

Track the reviewer model that raised each finding. After each review-fix pass, start a fresh review delegation for each model whose findings were addressed, using that same model. Give each reviewer its findings, the fix diff, the evidence for any rejected finding, and the check results. Ask it to verify the fixes and flag regressions. If that reviewer model runs out of usage before rechecking, fall back to another available non-author model per the fallback rules above and state the fallback explicitly. If a review round reports an unresolved or new finding that requires a fix, apply the fix routing above and have the model that reported it recheck the result in another fresh delegation. Repeat until the review rounds leave no findings that require fixes. The parent owns final verification and reports a blocker only if no eligible independent reviewer model remains available.

Verify through the normal entry point with realistic content and relevant states. For a visual change, inspect the integrated UI at the requested or affected viewports. For a performance change, compare the before and after measurements under the same conditions. Report the completed behavior, any provider fallbacks used, checks observed, and verification limits.
