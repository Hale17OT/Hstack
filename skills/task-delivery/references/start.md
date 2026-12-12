# Starting a T3 delivery run

Use the T3 workflow start tool if available. Pass the workflow name, an input object with `project`, `task` and `parentProviderInstanceId` strings, and one unique idempotency key. Keep the same key when retrying the same request.

Use the supervising thread's actual provider instance ID from the [account check](../SKILL.md#route-by-the-work), including for non-GPT parents. Never substitute a child ID, model name or email. Use `unknown` if unresolved, which disables GPT delegates. Start a new run if supervision transfers to a different account.

Omit the optional boolean `allowFable` by default. Set `"allowFable": true` only with explicit user authorization for paid Fable usage on this run and available credits. Never infer consent from the brief, quota or model catalog. This enables Fable for escalation and specialist review.

For the CLI, write exactly that input object to a UTF-8 temporary JSON file using a file-write tool or a literal shell here-string. Call the [launcher](../scripts/start_delivery.py) by absolute path with `python <script> <workflow> --input-file <file> --key <key>`. It passes the brief to the installed CLI as a single argument, including on Windows. Clean up the temporary input after the call.

Keep original text and accessible reference paths in the brief. The project stages share one checkout. The installed workflows serialize their runs on this host, with a paused run releasing its slot until it resumes. If T3 pauses a run because a provider is unavailable, report the error so the user can restore access and resume the run.

When the run completes, inspect the integrated diff and handoff, rerun the affected entry points and check the rendered result for UI work before reporting delivery. Report provider changes, unresolved findings and missing evidence. A stopped review or blocked slice leaves delivery open.
