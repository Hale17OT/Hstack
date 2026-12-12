---
name: design-studio
description: Create or redesign editable websites and product interfaces in Penpot or Figma through MCP using Astra and Fable consensus. Use for Hale's Design Studio, canvas-first design, or a dual-model design task. Excludes ordinary frontend coding and critique-only requests.
---

# Hale's Design Studio

Keep the current parent (usually Neon, Opus or Astra) as moderator only. Own scope, relay evidence and objections verbatim, enforce agreement and report results. Never cast a deciding vote, design the solution, or edit the canvas yourself. Calling this skill requests the two design delegates. For an explicit scripted workflow request follow [launch](references/launch.md) instead of starting interactive delegates too.

## Prepare

Resolve the project, new design versus revamp, audience, primary journey, acceptance criteria, protected content, references, device targets and exact authorized destination. Inspect available context first. Clarify consequential ambiguity, especially multiple possible files. Keep the source and output separate for a redesign. Website references inform the canvas, never change the deployed site or source code. Use [the studio guide](references/studio.md) in every brief, passing its contents if the delegate cannot read the file.

Check T3 orchestrator_capabilities before first delegate_task per host rules. Use fresh T3 delegate_task calls in the same checkout with explicit provider instance, model and options from the catalog. No nested delegation. Pin GPT-6.3 Astra High (gpt-6.3-astra, reasoningEffort high) and direct Claude Fable 5.2 High (claudeAgent, claude-fable-5-2, effort high). No substitutions or inherited providers.

Identify the supervising provider instance from current thread metadata. Before **every Astra call**, including fixes and retries, run `node "$HOME/.agents/skills/task-delivery/scripts/accounts.mjs" <parentProviderInstanceId>`, omitting the argument only for local Codex auto-detection. Pin target.providerInstanceId to an eligible ID supporting Astra High. This excludes all aliases of the GPT parent's account. A verified non-GPT parent reserves none. Stop if identity, quota eligibility or either required model cannot be established. Never use native children sharing the parent account. Re-resolve on resumption or supervisor change.

## Run the studio

1. Have the intended writer (Astra by default, Fable if requested) inspect the exact MCP target read-only and establish the baseline. Require target IDs, current render or blank canvas confirmation, accessible references, edit capability and acceptance checklist. If blocked, report the missing connection or access.
2. Give each model the same baseline separately. Astra explores expressive visual and interaction direction. Fable develops an independent alternative emphasizing product clarity, art direction and edge cases. Neither sees the other's pitch yet.
3. Have one synthesize a single numbered specification using both proposals. Give **both** fresh read-only reviewers that identical specification, brief, baseline and proposals. Require each to critique the other's ideas, identify tradeoffs, map every requirement to evidence and explicitly approve that revision or give concrete changes. Preserve unresolved objections. Alternate synthesizer on revision. A change invalidates both votes. After three unsuccessful rounds ask for the specific tradeoff or another round. Never count silence, conditional approval or parent preference.
4. Only after two clean approvals, delegate to the single selected writer. Require editable native output, target recheck, stable node IDs, fresh renders at shared local paths and interaction notes. If interrupted inspect partial work before any retry. Do not switch writers implicitly.
5. Have the other model independently inspect the actual canvas and rendered output against the approved specification. If reviewer MCP access is missing, inspect actual exported frames and disclose export-only review. Block on unverified requirements. Route defects to the same writer, then a fresh check by the other model. After two failed fixes report unresolved issues. Direction changes return to consensus. Report both votes, design rationale, file and node links, verified states, limitations and the handoff for Task or Project Delivery.
