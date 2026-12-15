# Shared interactive Studio rules

## Brief and routing

Keep one brief across handoffs. Record destination, audience, required outputs, protected decisions, acceptance criteria, evidence, owner approvals and excluded work. Preserve any user gate on verification or independent review. An optional idea cannot become a requirement through repetition.

Use the invoking skill's model choices and host delegation rules. Check T3 capabilities before first delegation as directed by the host. For GPT specialists use Hstack's Task Delivery account selector with the supervising provider and the installed selector's supported arguments. Reserve the supervisor's account, choose the first eligible compatible account and recheck on retry or resume. Never substitute an unavailable requested model. Record actual contributors. Specialists cannot delegate further.

## Decision record

Keep one stable ID per deliverable across revisions, retries and handoffs. Before spending a round, use [budget.py](budget.py) with Python 3.10+ and a persistent path in the authorized working area. Use a dedicated new JSON file in an existing directory per commission, outside published assets. Only the parent writes. Include the path, deliverable ID, latest evidence, open defects and next action in every handoff. If file writes are excluded, maintain the same record in the conversation. On resumption check that the file and ID exist. An empty status means no recorded history. Recover missing history before continuing. If a temporary file remains after interruption, inspect both versions before any further writes.

```text
python <core>/budget.py <record> <id> status
python <core>/budget.py <record> <id> round "v1"
python <core>/budget.py <record> <id> lock "v1"
python <core>/budget.py <record> <id> fix "cropped focal object at 390px"
```

- Creative Studio spends one round per distinct proposed direction. Design Studio spends one per numbered consensus revision, including the first. Reserve before generation or synthesis. Maximum three. Lock only after the skill's approval condition, recording the vote evidence or user choice in the handoff. A supplied approved direction can be locked directly.
- Keep the lock through corrections. Reopen only for a user change or a demonstrated conflict with an original requirement that requires changing direction. Record the reason with `reopen "reason"`. Reopening never resets counters. If a limit is reached, stop that activity and give the user a concrete choice. Only an explicit user extension permits `extend-round "approval reference"` or `extend-fix "approval reference"`, each granting one extra attempt.
- The initial production pass is separate. Batch reproducible defects against the brief into at most two correction cycles per deliverable. Reserve a fix before each corrective write. Inspect partial outputs before retrying. Verify each permitted correction, including the last, when authorized. Stop earlier if the same failing evidence persists twice without progress. A successful final check completes the work. Unresolved required defects block acceptance. Report evidence and the smallest decision needed. Never rename a deliverable to gain attempts.

## When to finish

A preference, optional polish or tooling limitation cannot invalidate an approval. For a failed verification method try one equivalent available check against the same criterion. If still unavailable, report the gap. Block only the affected required acceptance check, continue independent authorized work, and never reopen direction to debate export mechanics. Once acceptance is met, deliver immediately. Do not request another review to improve a score.
