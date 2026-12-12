---
name: task-delivery
description: Run Hale's T3 Task Delivery workflow for a scoped frontend, backend, or full-stack change in an existing project.
---

Use this when the user invokes $task-delivery or asks to use the Task Delivery workflow. Preserve the requested behavior, references, and constraints in the brief. Resolve the target to a T3 project ID or an absolute folder path. In a workspace with multiple repositories, use the one named by the user or the one that clearly owns the change. Ask only when the target or task remains ambiguous. Questions about the workflow itself require no run.

Start one `task-delivery` run using [the T3 launcher instructions](references/start.md). The workflow inspects the code, sizes the change, adds a design handoff for meaningful UI decisions, implements through the normal entry point, and reviews independently when scope, design, or risk warrants it. Keep the brief bounded to current acceptance criteria. Prefer existing code and a small complete change, especially when Sol is building a substantial task.

Report the run ID and initial status. The run is available in **Open workflows > All**. Report a launch error with its cause and keep implementation in the workflow.
