# Scripted mode

Use the registered design-studio workflow only when requested. Resolve the parent using the same account check as interactive mode, never a guessed ID. Use the current T3 project ID or absolute project path. Prepare a UTF-8 temporary JSON object with these six strings.

```json
{
  "project": "actual project ID or absolute path",
  "task": "original brief, protected elements, links and reference paths",
  "tool": "penpot",
  "destination": "exact authorized file/page and optional source node or new board location",
  "writer": "astra",
  "parentProviderInstanceId": "actual supervising provider instance ID"
}
```

Use figma or penpot, astra by default or opus for a Claude writer. The panel is Astra 6.3, Opus 5.6 and Neon at High. For a numeric request such as `$design-studio 9`, add the optional JSON number `"targetScore": 9` (1-10) separately from the task. Omit it otherwise. All three must approve and each must meet any target. Use the workflow start tool if available or run `python "$HOME/.agents/skills/design-studio/scripts/start.py" --input-file <path> --key <unique-request-key>`. Reuse the key only to retry the same launch. Remove the temporary input afterward. Report the run link and status. Never launch duplicate interactive agents.

After three unsuccessful rounds the workflow stops without editing. Report the scores and unresolved objections. Before resuming verify supervisor, account mappings and canvas identity are unchanged. If changed, reconcile any partial work and start a new run with the correct parent. A failed or partial edit requires inspecting the run-owned nodes before proceeding. Report unresolved gaps and any existing output even on a stopped run.
