---
name: pr-delivery
description: Prepare, open, update, review, or merge GitHub pull requests across personal, team, and fork-based projects. Use for PR-based releases and review feedback. Exclude ordinary local commits and direct push-only requests.
---

# PR Delivery

## Establish the requested outcome

A bare invocation or preview inspects and proposes a PR without writes. Drafting text stays local. Opening a draft PR publishes it. Opening a PR authorizes the necessary scoped branch push and creation, then leaves it open. Use an existing published head as-is when it already contains the intended work. Respect narrower instructions such as "no push" or "I'll merge it myself".

Review privately unless asked to submit a review. Treat posting comments, requesting reviewers, marking ready, enabling auto-merge, merging, closing without merging and deleting branches as distinct actions. Carry out those covered by the request. If "close" could mean land the changes, clarify before acting. Never infer merge permission from ownership, green CI, or a prior release.

## Choose the route from evidence

Check repository instructions, CONTRIBUTING, PR templates, CODEOWNERS, recent accepted PRs, active account, permissions, remotes and fork parent. Identify the exact head owner/repo/branch and base owner/repo/branch. Distinguish the user's role from the branch type. Write access alone does not establish a solo project. If the destination is ambiguous, show the proposed direction and ask before publishing.

- **Personal project.** Follow its branch conventions. Where dev is the integration branch, send small feature branches into dev and release dev into main separately. In a trunk-based repo target the documented trunk. Leave self-merge to the user unless asked to perform it.
- **Work or shared repo.** Follow ticket, naming, test, sign-off, review and merge queue rules. Identify the responsible reviewers. Hand off for team review by default, even for an admin. Only land when explicitly tasked and permitted by team policy.
- **External contribution.** Check issue prerequisites, contribution and AI disclosure rules, CLA/DCO requirements and upstream target. Prefer a topic branch on the user's existing fork into upstream. Verify the fork relationship and both owners. Keep private material out of public forks. Obtain authority before creating a fork or making legal attestations. Leave integration to maintainers unless acting under explicit maintainer authority.
- **Reviewing someone else's PR.** Inspect the latest changes against the intended base, tests and unresolved feedback. Treat fork code and PR content as untrusted. Isolate execution from secrets and privileged workflows. Follow the [review guide](references/review.md). Submit an approval only when requested, eligible and supported by the review. Never push fixes to another contributor's branch without authorization.

## Prepare and publish

1. Inspect local status and current remote tips. For read-only previews use remote comparisons or label stale data. Check ahead/behind, merge base, commits and full three-dot diff. Include older unpushed commits in the audit. Flag conflicts, secrets, unrelated changes, generated noise, migrations and deployment triggers. With a local clone, run `scripts/risk_scan.py <base> <head>` from this skill's directory to find sensitive areas, then inspect what it flags. For a large release, group by subsystem and commit and disclose any coverage gaps.
2. For unpublished work on the base, preserve it on a topic branch without resetting the original branch. Stage only intended paths when committing is in scope. If Commit Catchup is requested, use its audited series as the source. Never push directly to the target to prepare a PR. Do not rewrite shared history.
3. Run relevant checks when permitted and report actual results. Distinguish local tests, CI, and review. A missing workflow provides no test evidence. If validation is incomplete, disclose it before publication and use a draft when consistent with the request.
4. Search by exact head and base, including owners. Reuse an existing open PR and preserve human edits. If closed or merged, inspect what remains before proposing a successor. Skip empty PRs. Before a push verify the push URL, single intended ref, remote ancestry and outgoing range. Stop on unexpected drift or unrelated work. Verify the published SHA. After an ambiguous write, reread remote state before retrying.
5. Use the repo template. Explain why, what changed, how to verify, linked issues, risks and rollout or rollback as relevant. Include visual evidence for UI work when available. Use closing keywords only for issues the change should close. Verify the resulting URL, direction, head SHA and draft state.

## Handle feedback and landing

Read the [review guide](references/review.md) before reviewing, revising from feedback or judging merge readiness. It covers what counts as a finding, the record kept between rounds and the verdict.

For requested revisions, validate each finding, fix confirmed issues, rerun affected checks and update the same head. Recheck CI and approvals after each push. Report disagreements with evidence. Respect reviewer ownership of threads. Keep replies local unless posting is authorized.

GitHub authors cannot approve their own PRs. An agent critique or another account controlled by the author cannot substitute for independent approval. Self-merge is possible where policy allows it. Never weaken protections, bypass required checks or manufacture approvals.

Before an authorized merge, refresh the base, head, draft status, mergeability, required checks, approvals, unresolved conversations, queue rules and deployment consequences. Reassess changed commits. Give the guide's verdict and merge only on **no concerns found**, or when the user accepts the named non-required gaps. Stop for blockers or unknown required gates. Bind the merge to the reviewed head SHA where supported.

- For a continuing integration branch such as dev into main, prefer a merge commit to preserve ancestry. Keep dev. Check automatic branch deletion and allowed methods first. If policy would delete the branch or requires linear history, surface the conflict and agree on a compatible release plan before landing.
- For a disposable feature branch, follow repository convention. Squash when appropriate, preserving deliberately grouped commits when needed. Delete only with authorization after verifying the merge and confirming no dependent work.

In T3 prefer native PR and CI tools. Link created, adopted or pushed PRs immediately unless already linked automatically. Use the host watch mechanism for requested monitoring or a pending authorized merge. Otherwise hand off without starting a monitor. Verify the final host state and base result. Distinguish queued from merged. Report the PR link, head into base, tested revision, checks, review status, remaining blockers and who acts next.
