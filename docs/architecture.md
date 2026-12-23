# Studio architecture

Studio observes scripted workflows and interactive runs in T3. The local Node service reads the newest 100 matching scripted runs alongside thread projections in one read-only SQLite transaction. This avoids a second history store and works for existing runs. It depends on the T3 schema and cannot recover pruned events.

## Data flow

1. While clients are connected, the server polls every two seconds. It sends a normalized snapshot over same-origin Server-Sent Events on connection and after a change. A failed read triggers a warning and retry. The browser retains the last good view. Each `/events` snapshot has `runs` and a `hasMore` flag for older finished thread runs. `/events?limit=200` requests a larger window in multiples of 100. Older active and paused scripted runs and all live thread runs stay visible. Concurrent windows share one read, with a snapshot sized for each client.
2. The source adapter selects Task Delivery, Project Delivery, Design Studio and Designer runs with matching engine tags. It extracts routing candidates, capacity, fallback indexes and structured votes or verdicts. Turn and thread projections provide additional model metadata when available. A routed candidate is a plan, not evidence that the model completed a request. Missing or truncated results leave fields unavailable.
3. The browser sorts retained start and end timestamps into milestones. Replay reveals results on completion. For steps without an end timestamp, only the last frame shows the stored status and any recorded outcome. ELK arranges observed steps for React Flow. Edges indicate inferred ordering, and overlapping steps may appear in parallel. A dashed edge indicates that the destination step name contains fix, retry, fallback or revision. Multiple attempts stored in a single row share a node. Intermediate transitions and exact dependencies cannot be reconstructed.
4. Models totals delegated agents from the loaded runs in the browser. Its separate capacity check uses the existing Codex account probe on demand. The server returns provider instance IDs and window percentages. A current reading does not establish eligibility for a particular assignment.

## Thread history

The reader checks the three Hstack skill names. A completed skill tool invocation confirms a match. A successful direct read of a skill file supports an inference. An affirmative user request naming one skill alongside recorded delegation also supports an inference. Reading instructions can be research, so inferred matches are candidates. Conversation text alone cannot create a run. Unclassified turns with recorded children appear as direct delegations. Missing projections, deleted threads and pruned evidence can leave gaps.

Studio scans finished turns in batches, stopping after it verifies the requested window and one additional finished result. It evaluates live parent turns and turns with live children regardless of age. Across reconnects, the server keeps normalized skill matches and misses for finalized turns with item update metadata. It checks the count and latest update time of completed evidence items, so items that finalize after the parent can refresh its classification. It rereads live evidence and child status on each poll. The cache lives in server memory.

Studio uses a parent turn as the unit of history. A thread can contain multiple runs. Recorded parent links take precedence over temporal ordering, including during replay. Siblings can overlap or run sequentially. Their timing alone cannot prove that a review caused a correction. Thread history has no synthetic quota readings. The server builds desktop links for parent and child threads from the same local environment identifier and each encoded thread ID. The browser can see those identifiers and project names. A missing environment file disables links.

## Boundaries

The server accepts loopback requests for the configured numeric host and port. It rejects foreign origins, serves only built assets, and exposes no workflow controls in default mode. This is a single-user local tool. Other processes on the same machine can reach it. Run identifiers, step names and provider IDs are visible. Child roles and focus areas are inferred locally using fixed keyword lists against the first 200 characters of delegation titles. Only matching category names reach the browser. Unmatched children keep their numbered labels. Thread and delegation titles reach the browser as `name`, cut to 160 characters, so the operator can tell runs apart. They can quote a request. **Hide titles** removes them in the browser, and the HTML export never reads them. Scripted delivery runs can store the whole brief as their title, so the adapter substitutes the workflow name. Designer runs send only the draft name and step labels. Raw prompts, agent output and credentials are omitted.

Provider failure text can name accounts and paths. The adapter matches it against fixed reasons such as "Usage limit reached" and sends only the reason. Pending runtime requests send their kind and time, not their content. The server reads provider display names, drivers and enabled flags from T3 settings once a minute and sends nothing else from that file.

A child agent's first turn is matched to its delegation by start time with a two-second tolerance. T3 records the two events milliseconds apart, so an exact match misses most of them. No additional history is written. HTML export is an explicit local download of one run's timeline without account IDs or quota data.

The sample page uses client fixtures and never subscribes to T3 or probes accounts. It shares the same renderer. See the repository README for setup and tests.

## Technical plan for phases 1–3

Route the existing normalized snapshot through `milestones` and `at` in `studio/timeline.js`, then derive the graph, groups, lanes and diagnostics from the visible step projection. Keep the replay cursor in `studio/RunView.jsx` and selection, focus and expansion keyed by stable run and step IDs. Deriving a shared view in the browser keeps replay consistent across panes and avoids a second streaming schema for presentation state. Extend source normalization only if a needed fact can be read from an existing field and exposed as allowlisted metadata. Reuse React Flow, ELK and the existing SSE transport. No dependencies, T3 writes, database schema or storage changes are required.

### Phase 1 — Canvas and replay

Use React Flow zoom to select card content within a stable node footprint, and use its minimap for navigation. Animate active cards or edges with CSS and honor `prefers-reduced-motion`. Keep layout changes separate from zoom and status updates. Fit on initial load or explicit request and preserve manual pan and zoom during regular updates.

Traverse visible edges in both directions for focus, with a visited set and distinct styling for recorded delegation, continuation and inferred ordering. Seek to the prefix ending at the selected step’s start event, then resume ordinary playback. Preserve milestone tie order and reveal result-derived fields only at completion or in the terminal frame for a step without a recorded end, following the existing replay rule. Store paused position by step ID and event kind so incoming events can refresh the prefix without jumping to latest.

### Phase 2 — Groups and nested detail

Derive group IDs and membership from recorded branch relationships and a small per-workflow mapping of normalized scripted step names to inferred stages. Use the observed step ID for selection and navigation. Apply collapse after replay filtering, summarize only visible members, and project boundary edges onto visible group representatives. Deduplicate projected edges and remove self-links. Use the same hierarchy for the keyboard-accessible list and allow an explicit reveal to reopen a selected step’s group. Render attempt or continuation details from retained evidence and show gaps when a child or outcome is unavailable.

### Phase 3 — Timeline and diagnostics

Assign visible intervals to lanes with a stable start-time order and reuse lanes when intervals end. Clip in-progress bars at the replay cursor and omit final duration until the end is visible. Route lane selection and scrubbing through the same step selection and cursor. Derive review and failure traces from structured verdicts, revisions, statuses and recorded links first. Use known scripted step families for labeled inferences and leave ambiguous transitions unresolved. Preserve attribution provenance during normalization because the current adapter can fall back to plan metadata. Aggregate visible step counts and recorded durations by model, effort and provider account with explicit plan and unknown buckets. Keep account metadata within the local UI and quota reads on the existing on-demand path.

### Verification and recovery

Extend disposable snapshot and timeline fixtures to check tied milestones, missing and pruned evidence, overlapping intervals, collapse across recorded links, and result visibility at each prefix. Use the existing Studio UI harness for desktop and mobile sample journeys, including keyboard use and reduced motion. Test read failure and reconnect with the last successful snapshot retained. On resync, reconcile selection by ID and keep playback paused at the retained milestone or nearest earlier frame if it disappeared. Keep latest mode following incoming updates. If layout fails, retain the shared step list, timeline and details. Check that SSE and the full-run HTML export preserve their existing privacy boundaries.

## Phase 4 — Workflow Designer technical plan

### Draft model and Studio integration

Designer owns a draft with four fields, `version` (1), `name`, `nodes` and `edges`. Each node has a stable ID, type, label and x/y coordinates. Agent and review nodes carry model, account alias, effort and assignment. Each edge has an ID, source, target and route. The format version is independent of T3 workflow versions.

Using React Flow's node and edge objects as the stored format would simplify UI wiring and couple saved files to renderer state. Store domain records and derive React Flow nodes, edges and the keyboard and touch editor from the same draft. Keep selection and viewport transient. Send canvas operations, form edits and list actions through the same edit functions so the views share validation and produce the same saved graph.

Each parallel split has at least two distinct destinations. Branches can converge on a shared downstream step. Decisions have yes/no routes, approvals have approve/reject and reviews have pass/changes. Conditions are descriptive text. A changes edge returns to a forward ancestor, with a correction limit of 1–10 and an implied stop on exhaustion. Validation checks cycles and reachability on the forward graph independently of correction edges.

### Persistence and T3 boundary

Each saved name maps to a localStorage entry under `hstack.designer.v1/`. Changing the name and saving creates a copy. Edits replace objects without mutating the template fixtures. Before replacing state, the importer checks JSON structure, IDs, endpoints, routes and size (1 MiB, 200 nodes, 600 edges). Incomplete logic remains editable. Storage errors retain the active draft. Export includes authored assignments and account aliases. Never put credentials in these fields.

T3 loads TypeScript source that registers `T3.workflow(name, { version, payload }, handler)` with an Effect handler. Its definition save contract accepts a file name and source text. Hstack uses typed `T3.agent.try` stages with model and provider settings, `T3.ask` for human decisions, `T3.stop` for terminal blocks and `T3.within` for concurrency limits. A designer split and join expresses intended parallel work. T3 pool limits control admission to a shared resource. Phase 4 produces only Studio JSON. It adds no TypeScript generation, T3 file or RPC writes, account probes, run controls or server endpoints. Keep the existing viewer projections, usage check and SSE path intact.

### Templates and verification

- **Task Delivery** (`task-delivery@12`) shows scope and routing, optional design, implementation and verification, with a conditional independent review and correction path.
- **Project Delivery** (`project-delivery@13`) shows requirements, optional human clarification and design, a verified core slice with independent review, MVP completion and final review.
- **Design Studio** (illustrative draft based on `design-studio@4`) shows target inspection, distinct pitches, synthesis, votes on the same revision, clarification when consensus stalls, one canvas writer and independent rendered review. The draft bounds correction explicitly. Each template simplifies script behavior and does not mirror dynamic routing, retries or scheduling.

Run `npm test`, `npm run check-designer` and `npm run check-ui` from Studio with the production build running. Check desktop dragging and mobile inspector edits, template isolation, correction bounds, round trips and import failure.

## Phase 5 - Local workflow execution

### Control boundary

`npm start` keeps execution disabled. `npm run execute` enables a local operator session with one explicit HSTACK_PARENT. The server checks T3 settings at startup, refuses a separate history database and pins the CLI to the viewer's T3 home with --base-dir. Host, Origin, JSON content type and a custom X-Studio header protect browser mutations. Local processes are trusted. The sample UI never calls this endpoint.

`studio/execution.mjs` reads active projects from the read-only database and rechecks the confirmed root and provider before launching. Only four names and their specific inputs reach the CLI. The Windows desktop launcher is resolved to Electron and its bundled script, so briefs never pass through a command shell. The adapter limits the request to 1 MiB and the entire command to a conservative 15,000 bytes on Windows and 100,000 elsewhere. CLI output and errors can include private content. The adapter projects run ID/status or the requested run's question titles, choices and timestamps. It does not return raw CLI errors or question data. Check detailed evidence in T3 before approving consequential actions.

### Execution semantics

The installed studio-designer@1 definition accepts the v1 snapshot as JSON text. Studio validates the draft and both sides apply workflows/shared/execution.ts. One interpreter keeps workflow source under operator control. No generated source is installed. Model selection uses shared routing. GPT requires auto, Opus supports direct Claude or explicit Antigravity and Neon uses Antigravity. Review and parallel agents request plan mode and receive read-only instructions. This is not filesystem isolation. Assign only independent read-only branch work.

T3 owns durable state. Deterministic step names include visits. Decisions and approvals use T3.ask with a seven-day timeout. A branch passes its last output to a single join in graph order. At most four parallel legs run concurrently. Corrections pass findings and the earlier result back to an agent. Validation rejects forward cycles, ambiguous joins, crossing correction paths and a conservative bound above 512 activations. A blocker or exhausted review stops execution. T3 can retry paused steps, including after a Studio restart.

### Recovery and verification

The browser stores a request key and digest in session storage before launch and the run ID on acknowledgement. Storage failure limits recovery to the current page. A lost response can be reconciled against workflow_runs.idempotency_key or retried with the same key. SSE selects the recorded ID and includes older paused and active workflows. Controls require an active Hstack workflow with the configured parent, including matching runs launched outside Studio. A question is checked again against T3 before sending a stable signal ID. A concurrent answer can still win. Refresh T3 when delivery is unclear.

Run npm test in studio and python verify.py in the repository. For check-execution.mjs, use a disposable T3 home named hstack-ex- followed by a unique suffix with Workflows enabled, a configured test provider and only the Designer interpreter and shared files installed. Start its server with --no-browser --auto-bootstrap-project-from-cwd in an empty project under that home. Point Studio at that home with T3CODE_HOME and a dedicated PORT. Run node check-execution.mjs with that PORT. It submits only an approval graph, drops a launch acknowledgement, recovers after reload, answers on desktop and cancels on mobile.
