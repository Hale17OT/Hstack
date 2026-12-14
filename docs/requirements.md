# Hstack Studio requirements

A local operator can follow Task Delivery, Project Delivery and Design Studio runs and direct T3 delegation without intervening in execution.

- Browse the newest 100 scripted runs alongside all live thread runs and the newest 100 finished thread runs. Show live runs first and allow loading older finished thread history in increments of 100. Search names or IDs, filter by source and status, group by project or thread and open history at the first recorded milestone.
- Explain inferred skill matches, show recorded parent and child relationships and link to their T3 conversations when an environment is available. Keep discussion alone out of execution history.
- Inspect a step from the live canvas or an equivalent list. Identify recorded outcomes, retries, fallback candidates, vote revisions, models and effort when available.
- Replay start and end milestones, return to latest, and download a self-contained HTML timeline. Label inferred ordering. Keep replay separate from workflow execution.
- Distinguish historical five-hour and weekly quota readings from a fresh, explicitly requested account check. Show missing readings as unavailable.
- Support keyboard navigation and narrow screens. Provide isolated examples for parallel work, correction, voting, fallback and failure.
- Retain the last successful view during read failures and resynchronize on reconnect. Keep raw task text and agent replies out of the API. Never write to T3 or start model work.

## Studio phases 1–3

### Phase 1 — Canvas navigation

- Show status and a short label at low zoom, then model, effort, elapsed time and a recorded outcome when zoom and the current replay frame allow. Provide a pannable minimap and fit control. Mark active work with motion and a persistent status cue. Honor reduced motion.
- Focus a step and highlight its visible ancestors and descendants with recorded and inferred links distinguishable. Clear focus to restore the full canvas. Replay from a selected step’s start milestone, retaining all earlier milestones in the frame and allowing the operator to return to latest.

### Phase 2 — Execution structure

- Expand and collapse branches and stage groups in the canvas and step list. Summarize the visible steps and their status when collapsed. Preserve selection and replay position when toggling a group, with a way to reveal the selected step again.
- Label inferred stages and offer nested detail for recorded child turns, continuations and attempt information when available. Keep unclassified steps accessible. Preserve recorded parentage and distinguish actual nesting from grouping inferred from scripted step names.

### Phase 3 — Timeline and diagnostics

- Show concurrent intervals on separate lanes and keep timeline scrubbing synchronized with the canvas and step list. Show review, correction and re-review sequences with recorded verdicts or revisions when available. Label inferred ordering and leave missing rounds unknown.
- From a failed step, show the recorded failure summary and related predecessor, retry or fallback steps. Distinguish an observed relationship from an inferred one and leave the cause unknown when evidence is missing.
- Break down visible steps by model, effort and provider account, with counts and recorded durations where available. Distinguish observed execution, routing plans and unavailable attribution. Keep historical quota and the explicit current quota check separate.

### Acceptance and recovery

- At 1280 × 800, verify keyboard and pointer access to zoom, minimap, focus, branch toggles and replay controls. At 390 × 844, verify touch access to selection, branch toggles, scrubbing and details without page-level horizontal scroll. Provide equivalent list navigation when the minimap is hidden or the graph cannot lay out.
- Use sample runs with overlapping work, nested branches, review loops, failure, fallback and missing evidence. At each replay position, check that views agree on which steps and results are visible. Check reduced motion and recovery from an interrupted stream, preserving a paused historical position and resuming updates when the connection returns.
- Keep T3 access read-only. Use existing dependencies and storage, keep raw prompts, replies and credentials out of all views and payloads, and keep account IDs and quota data out of the offline export.
