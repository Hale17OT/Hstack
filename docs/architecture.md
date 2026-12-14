# Studio architecture

Studio observes scripted workflows in T3. The local Node service reads the newest 100 matching runs and their steps from T3's SQLite database in a short read-only transaction. This avoids a second history store and works for existing runs. It depends on the T3 schema and cannot recover pruned events.

## Data flow

1. While clients are connected, the server polls every two seconds. It sends a full normalized snapshot over same-origin Server-Sent Events on connection and after a change. A failed read triggers a warning and retry. The browser retains the last good view. A reconnect receives a fresh snapshot.
2. The source adapter selects Task Delivery, Project Delivery and Design Studio runs with matching engine tags. It extracts routing candidates, capacity, fallback indexes and structured votes or verdicts. Turn and thread projections provide additional model metadata when available. A routed candidate is a plan, not evidence that the model completed a request. Missing or truncated results leave fields unavailable.
3. The browser sorts retained start and end timestamps into milestones. Replay reveals results on completion. For steps without an end timestamp, only the last frame shows the stored status and any recorded outcome. ELK arranges observed steps for React Flow. Edges indicate inferred ordering, and overlapping steps may appear in parallel. A dashed edge indicates that the destination step name contains fix, retry, fallback or revision. Multiple attempts stored in a single row share a node. Intermediate transitions and exact dependencies cannot be reconstructed.
4. Usage shows the latest recorded routing snapshot for the selected run. Its separate current check uses the existing Codex account probe on demand. The server returns provider instance IDs and window percentages. A current reading does not establish eligibility for a particular assignment.

## Boundaries

The server accepts loopback requests for the configured numeric host and port. It rejects foreign origins, serves only built assets, and exposes no workflow controls. This is a single-user local tool. Other processes on the same machine can reach it. Run identifiers, step names and provider IDs are visible. Task titles can contain prompts, so the adapter substitutes workflow names. Raw prompts, agent output and credentials are omitted. No additional history is written. HTML export is an explicit local download of one run's timeline without account IDs or quota data.

The sample page uses client fixtures and never subscribes to T3 or probes accounts. It shares the same renderer. See the repository README for setup and tests.
