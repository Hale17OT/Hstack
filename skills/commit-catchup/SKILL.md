---
name: commit-catchup
description: Reconstruct accumulated uncommitted Git work into chronological, dependency-safe commits with evidence-based dates. Use for commit catchup, splitting a backlog after days of edits, or planning a historical commit series. Excludes routine single commits and rewriting published history.
---

# Commit Catchup

A direct `$commit-catchup` request creates local commits for the intended backlog. Honor narrower scope. For a preview, inspect and propose the series without writing files, staging, committing or pushing. Automatic discovery alone grants no permission to mutate. Push only when requested, to the exact authorized destination.

## Reconstruct before staging

1. Read applicable instructions and recent commit conventions. Establish each repository root, branch, HEAD, upstream and ahead/behind state. Separate existing local commits from pending edits. Verify the remote tip when publishing. A commit timestamp alone cannot establish the time of the last push. Preserve existing history. Resolve ambiguity about repository or branch before mutation. Stop on conflicts or unfinished Git operations.
2. Capture staged and unstaged diffs separately, untracked paths, deletions, renames, modes, submodules and relevant ignored outputs. Record timestamps **before** running builds or formatters. Preserve partial staging and unrelated work. Review new files and binary sizes. Exclude secrets, private data, caches, raw test runs and accidental exports. Include intentional deliverables, source documents and cited evidence after inspection. Account for every pending path, including exclusions. Never blanket-stage or clean the workspace.
3. Build a timeline from available edit records, patches, session history and reliable saves. Use the latest supported edit for each coherent group. Treat file mtimes as estimates and check for bulk copies, restored files, future dates and clock skew. A shared file's last save cannot date each hunk. Preserve timezone offsets. Flag estimates and gaps. Use current time for undated work at the end unless exact reconstruction is required, in which case resolve the gap first. Never invent spacing or authorship.
4. Group by independently useful change, following chronology and dependencies. Keep contracts, migrations, utilities, consumers, fixtures and tests together or introduce prerequisites first. Split shared files by feature when supported by evidence. If chronology conflicts, combine dependent edits at the latest supported time and explain. Avoid arbitrary daily buckets or a target commit count. Share a compact plan for large batches and continue within authorization.

## Build and verify

- Freeze the intended final snapshot independently of the series. In a temporary index seeded from the original HEAD, apply only reviewed changes and record `git write-tree`. Keep temporary data outside the project. Preserve the real index. For mixed staging or complex splits, assemble candidates in isolation and integrate only if original HEAD, index and worktree still match the captured state. Never overwrite concurrent edits, reset hard, stash unrelated work or rewrite pre-existing commits.
- Record the plan below before committing. Stage exact paths or hunks, inspect each cached diff and run whitespace and available secret checks on every addition, including intermediate content. Follow hooks and signing rules. Set both `GIT_AUTHOR_DATE` and `GIT_COMMITTER_DATE` per commit to the planned ISO instant with offset. Scope environment changes to the command. Respect explicit user date preferences over this convention.
- Verify **each changed snapshot** without later files leaking into it. Use a disposable clean checkout or equivalent. Check imports, exports, test helpers, generated clients and shared types. Run affected type checks or compilation on every code-changing commit and focused behavior tests where relevant. Check links and referenced assets for docs. Run final affected builds, tests and appropriate user journeys. Distinguish pre-existing failures by reproducing on the base. Record coverage by SHA and disclose unavailable checks.
- If a dependency fails, regroup only newly prepared unpublished work, rerun affected snapshots and compare to the frozen tree again. Preserve final source content. Stop on a repeated unresolved failure and report the last verified point. Use independent review when authorized for complex series, with attention to intermediate dependencies and exclusions. Otherwise self-review. After interruption, reconcile actual commits with the plan before resuming.

## Audit the series

Run `python <skill-directory>/scripts/audit.py <plan.json>` from the target repository. Use a temporary UTF-8 JSON file with full object IDs, repository-relative Git paths (both sides of renames) and dates in Git strict ISO format. Example shape with abbreviated placeholders for readability

```json
{
  "base": "original HEAD hash",
  "tree": "independently frozen final tree hash",
  "commits": [
    {"date": "2026-12-09T10:30:00+03:00", "paths": ["src/api.ts", "src/page.ts"]}
  ]
}
```

The read-only audit checks the new linear series ending at HEAD, path sets, both dates, order and final tree. It cannot establish historical truth or test behavior. For explicitly different date conventions or an initial commit without a base, verify the equivalent checks manually and explain deviations. Reconcile remaining status with exclusions and original staged state.

## Publish only on request

Verify the exact push URL, branch, outgoing range (including older unpushed commits), remote ancestry and any branch protections. Withhold publication on failed checks, material verification gaps, unexpected outgoing work, drift or divergence. Use an explicit single refspec such as `git push --no-follow-tags origin HEAD:refs/heads/dev` only for that authorized target. Check for mirror settings and multiple push URLs first. Never force, push all branches, bypass hooks or promote to another branch. Verify the exact remote ref equals the audited SHA. On ambiguous failure inspect the remote before any retry.

Report per-repository base and tip, dates and confidence, commits by day or feature, checks and review coverage, excluded or remaining work and exact publication status. If already caught up, say so without manufacturing commits.
