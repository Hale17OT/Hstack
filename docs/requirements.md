# Hstack Studio requirements

A local operator can follow Task Delivery, Project Delivery and Design Studio runs and direct T3 delegation without intervening in execution.

- Browse the newest 100 scripted runs alongside all live thread runs and the newest 100 finished thread runs. Show live runs first and allow loading older finished thread history in increments of 100. Search run, agent and failure text, filter by project, workflow, model and outcome, and group by day, project or conversation. Open a run at its latest state.
- Explain inferred skill matches, show recorded parent and child relationships and link to their T3 conversations when an environment is available. Keep discussion alone out of execution history.
- Open on what needs the operator: unanswered agent questions, approvals and sign-ins, paused scripts, and recent failures that can be dismissed. Name accounts whose latest recorded attempt hit a usage limit.
- Compare models and accounts by delegated agents, recorded time, kind of work, failures and most common reason over a chosen period. State where the loaded history starts.
- Show conversation, delegation and Designer step titles in the local browser with a control that hides them. Never include titles, accounts or quota in an export.
- Report failures in a fixed vocabulary. Never send raw provider errors, prompts or replies to the browser.
- Inspect a step from the tracks, the map or an equivalent list. Identify recorded outcomes, retries, fallback candidates, vote revisions, models and effort when available.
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

## Phase 4 — Workflow Designer

Studio users can draft a workflow from a blank canvas or an editable example, validate its structure, and share it as versioned JSON. Drafts are non-executable. The run viewer, replay, HTML export and read-only server remain available alongside the designer.

- **WD-1** Add, select, move, connect, edit and delete steps and connections with React Flow drag and drop. Provide equivalent keyboard and touch controls through a step list, connection controls and a properties panel. Every edit must be available without dragging.
- **WD-2** Configure a model, account alias, effort and assignment on each agent or reviewer. Make it clear that account availability is unverified.
- **WD-3** Model sequential steps, parallel branches, decisions with labeled outcomes, agent review and human approval. Allow a changes-requested outcome to return to an earlier step for a bounded correction loop. Stop after the chosen correction limit.
- **WD-4** Report issues against steps, connections or draft fields. Catch missing assignments or references, duplicate IDs, invalid or unreachable connections, incomplete outcomes, parallel splits with fewer than two distinct destinations and unbounded cycles. Drafts with incomplete workflow logic can still be saved and edited.
- **WD-5** Save and reopen drafts in the same browser. Import and export versioned JSON with layout, agent settings and assignments. Verify that export and re-import preserve the graph and that malformed or unsupported files leave the active draft intact. Never read credentials, live quotas or observed run data into drafts.
- **WD-6** Offer independent editable copies of Task Delivery, Project Delivery and Design Studio. Show their characteristic routing, review and approval stages as illustrative designs. Test their creation, editing and persistence on desktop, with keyboard alone and on a narrow touch viewport. Verify the existing viewer still loads and replays samples.


## Phase 5 — Local workflow execution

- **EX-1** Keep execution off by default. Enable it explicitly in the local Studio server, then require an operator to confirm each launch with a selected T3 project, a nonempty task brief and the actual supervising provider instance to reserve. Block launch if any is unresolved. Saving, importing, opening an example and replaying history never start work. Demo mode remains inert and sends no execution or account requests.
- **EX-2** Offer distinct launch actions for the installed Task Delivery, Project Delivery and Design Studio definitions and for a validated Designer graph. Registered runs keep their existing routing and required inputs, including tool, exact destination and writer for Design Studio. A graph run uses an immutable snapshot and a separately installed, versioned interpreter. Studio never generates or installs workflow source from a draft.
- **EX-3** Ask the operator to choose decision and approval outcomes. Show the current question and allowed choices. Run parallel branches within a concurrency cap and release their shared successor once all activated branches arrive successfully. A structured review pass advances and changes requested returns to the configured correction target. Stop visibly on exhaustion. Missing or invalid results, unresolved routing and interrupted branches cannot satisfy a gate or join.
- **EX-4** Show live status, steps, pending input and the disposition of each action. Let the operator answer the current question, cancel an active run or resume the failed step of a paused run after resolving its blocker. Show the affected step and warn about any partial side effects before retry. Cancellation halts further work and leaves completed external edits in place.
- **EX-5** Reuse a launch attempt's key after a timeout, reload or duplicate submission and reconnect to its T3 run. An intentional new run requires a new confirmation and key. Recover live state from T3 after reconnect or Studio restart. Surface unknown outcomes and require reconciliation before any action that could duplicate work. Keep raw tasks, agent replies and credentials out of history, SSE and offline exports.
