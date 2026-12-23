# Hstack

Six interactive skills and companion scripted [T3 Code](https://t3.codes/) workflows for implementation, delivery, design, visual production, Git history and pull requests.

| Skill | When to use it | What it checks |
| --- | --- | --- |
| [Task Delivery](skills/task-delivery/SKILL.md) v12 | A scoped change in an existing project | Relevant tests, rendered UI evidence and independent review when required |
| [Project Delivery](skills/project-delivery/SKILL.md) v13 | A project spanning multiple features | A working slice before expansion and a second review after integration |
| [Design Studio](skills/design-studio/SKILL.md) v7 | A new design or redesign in Penpot or Figma | Agreement on one proposal, one canvas writer and independent visual inspection |
| [Creative Studio](skills/creative-studio/SKILL.md) v1 | Concept art, storyboards and 3D environments | User selection, composition, asset provenance and production handoff |
| [Commit Catchup](skills/commit-catchup/SKILL.md) | Split accumulated edits into chronological local commits | Intermediate dependencies, both timestamps, planned paths and final tree |
| [PR Delivery](skills/pr-delivery/SKILL.md) | Prepare, open, review, update or merge a GitHub PR | Branch direction, contribution rules, checks, tracked findings, a merge verdict and merge strategy |

Use `$pr-delivery preview` to inspect the proposed PR without publishing. Try `$pr-delivery open a release PR from dev into main and leave it for me` or `$pr-delivery submit this fix from my fork for maintainer review`. Opening a PR leaves it open unless you also request a merge. Reviews use a bundled offline risk scan and remember findings between rounds in a local record inside `.git`. The review approach adapts ideas from [PR-Agent](https://github.com/The-PR-Agent/pr-agent).

Use `$commit-catchup preview` for a read-only plan or `$commit-catchup` for local commits. Include an explicit destination such as `push to origin/dev only` to publish. This interactive skill includes a Python audit helper.

Both interactive Studios use [shared rules](skills/studio-core/rules.md) and a persistent per-deliverable budget. Creative Studio is interactive only. The scripted Design Studio workflow retains its own controls.

## Hstack Studio

Open [Workflow Designer](http://127.0.0.1:4317/#designer) after starting Studio. Choose a template in the library or start with a blank workflow. Drag steps onto the graph or press a step button to add one. In the inspector, select a step, edit its properties and choose destinations for each outcome. Use **Focus selected step** to zoom to a card and **Checks** to locate incomplete paths.

**Save** stores a named draft in this browser. Change its name to save a copy. **Export** downloads a Studio JSON file containing the layout, assignments and account aliases you entered. Keep secrets out of these fields. Use **Import** to reopen it elsewhere. The three templates illustrate the registered workflows. Editing a draft never changes a T3 workflow or starts a run.

Run `npm run check-designer` in `studio` with Studio running for the desktop and touch checks in Edge. Set `BROWSER_CHANNEL` to select a different installed browser channel.

Run the optional read-only dashboard with Node 22.18 or later from this checkout.

```sh
cd studio
npm ci
npm start
```

Open [Studio](http://127.0.0.1:4317/) or [explore sample runs](http://127.0.0.1:4317/?demo).

- **Now** answers what is running and what needs you: agents waiting for an answer, approval or sign-in, runs that failed in the last three days, and accounts whose latest recorded attempt hit a usage limit. Dismiss a failure to clear it.
- **Runs** lists every loaded run. Search run names, agent names and failure reasons, filter by project, workflow, model or outcome, and group by day, project or conversation. Press `/` to search. **Load older runs** adds 100 finished thread runs at a time.
- **Models** shows which models did the work, what kind of work each one got, how often it failed and why, and the same per account. **Check accounts now** asks each enabled Codex account for its remaining allowance.
- **Designer** drafts workflows.

Color always means a model or an outcome. Long gaps with no recorded work are compressed on tracks.

Studio reads the newest 100 scripted Hstack runs plus older active or paused workflows, all live thread runs and the newest 100 finished thread runs in `~/.t3/userdata/statev2.sqlite`. Thread runs include interactive skill activity and direct agent delegations. Live runs appear first, including turns whose child agents are still active. Open a thread run to see the evidence for its classification. **Open in T3** requires T3 desktop and the matching `environment-id` file beside the database.

Set `T3CODE_HOME` for a custom T3 home, `HSTACK_DB` for another T3 database or `PORT` for a different loopback port. Use the numeric loopback URL printed at startup. The sample page works without T3.

Replay uses retained timestamps. Thread graphs group explicitly linked turns before pagination. Thin edges show delegation and heavy edges continue the conversation. Separate user requests stay separate even in the same thread. Scripted workflow connections infer ordering from timing. Missing results stay unknown.

Conversation titles, delegation titles, Designer step names, project names, account display names and environment, thread, run, step and provider identifiers are visible in the browser. Titles can quote what you asked for. **Hide titles** replaces them with generic names on screen, for example before sharing it. Exports always leave out titles, accounts and quota. Prompts, replies and raw provider errors never leave the server. Use Studio on a trusted machine and keep it on loopback. See [architecture](docs/architecture.md) and [requirements](docs/requirements.md).

### Run a workflow

Use a trusted local T3 installation with Workflows enabled. Follow **Set up** below first. For an existing Hstack installation, add `workflows/studio-designer.ts` and `workflows/shared/execution.ts` at the same relative paths under the T3 home. Keep the shared routing files current. Restart T3 if its workflow catalog has not refreshed.

In PowerShell, from `studio`, set the actual supervising provider ID from T3. Replace the example with your own. The router reserves this GPT account and its aliases. Studio checks that the ID is enabled at startup. It cannot identify the supervisor for you.

```powershell
$env:HSTACK_PARENT = "codex_3"
npm run execute
```

Use a free port or stop the earlier viewer first. `HSTACK_DB` overrides are refused in execution mode. The viewer and CLI share `T3CODE_HOME`. Keep this server on a trusted machine. Other local programs can submit commands while it is enabled. Close it when done.

- **Run workflow** starts one of the three installed delivery or design scripts. Design Studio also requires a tool, authorized destination and writer. **Run** in Designer sends the current graph, including unsaved edits, to the separate interpreter. An illustrative template runs its own graph, with different behavior from the registered script.
- Select a project and enter the task. Review the root, supervisor and any imported instructions before **Start run**. Agents may edit files and consume provider quota. Keep secrets out of inputs. T3 retains them and the local CLI receives them as arguments.
- For a no-agent example, connect Start to Approval, route approve and reject to separate End steps, and enter "Review the release checklist". Open the run and choose **Manage** to answer or cancel. Check the project for partial edits before retrying a paused step. Cancellation leaves completed work intact. Stopped and completed runs are terminal.
- After a lost response, reopen the launch dialog in the same tab and choose **Find earlier run**. Retry only with identical inputs. If you closed the tab, lost browser storage or switched environments, check T3 history before starting again.

Designer supports the template models and automatically routed GPT accounts. Use **auto** with medium or high effort. Decisions and approvals ask a person. Parallel legs must be independent chains of planning agents converging on one join. Review corrections return to an earlier sequential agent. Long inputs can exceed the CLI limit even when a draft fits browser storage. See [architecture](docs/architecture.md) for limits and test setup.

### Explore an execution

In the samples, open **Runs** and choose **Billing screens and API**. Its turns include two parallel assignments, a review, a correction and a recheck.

- **Tracks** gives each agent a row on a shared clock. Fold a turn to hide its agents. Select a track for its model, effort, account, outcome and failure reason.
- **Map** shows who delegated to whom. **Group by turn** or **Group by stage** condenses it. Select a step and turn on **Highlight path** to follow its ancestors and descendants. On large desktop maps, drag the minimap or focus it and use the arrow keys.
- **Reviews** lists review rounds, corrections, failures and what followed them.
- **Breakdown** sums recorded step time by model, effort and account. Simultaneous work can add up to more than the elapsed time. Routing plans and unverified selections do not establish which model actually ran.
- **Replay** steps through recorded events and hides anything that had not happened yet. **Replay from here** starts at the selected step. Use **Latest** to return to the current state.
- **Export** downloads the timeline as one offline HTML file.

Run `npm test` in `studio` for disposable SQLite and streaming checks. With Studio running, use `npx playwright install chromium` then `npm run check-ui` for desktop and mobile sample journeys. You can also set `BROWSER_CHANNEL=msedge` to use installed Edge.

## Set up

Use the latest main branch. Earlier commits reconstruct the development sequence from saved snapshots and chat records. Some intermediate versions are grouped, and historical versions can call paid models automatically.

1. Configure T3 Code with workflows and delegation enabled. The scripts target Codex (Astra 6.3 and Sol 6.2), Claude (Opus 5.6, with Opus 5.5 on Antigravity as a fallback) and Gemini (Neon). Check your model catalog and provider IDs against [the router](workflows/shared/delivery-routing.ts). Availability depends on your accounts.
2. Install Node.js 22.18 or later, Python 3.10 or later and the Codex CLI. The Python launchers also need the T3 CLI. For canvas work, connect Penpot MCP or Figma Console with its Desktop Bridge.
3. Copy all directories (including the shared studio-core folder) inside `skills/` into `~/.agents/skills/`. Copy the contents of `workflows/`, including `shared/`, into `~/.t3/workflows/`. Back up conflicting files first. Keep these relative paths because the skills share launchers and routing code.
4. Check that T3 lists the four workflows. [hale-delivery.ts](workflows/hale-delivery.ts) registers both delivery workflows. [design-studio.ts](workflows/design-studio.ts) registers the third. [studio-designer.ts](workflows/studio-designer.ts) runs Designer snapshots.

## Use a skill

```text
$task-delivery Fix the mobile checkout form and verify error recovery.
$project-delivery Build an appointment scheduler, starting with one complete booking.
$creative-studio Explore three cave compositions for desktop and portrait. Stop for my choice.
$design-studio 9 Redesign the selected Penpot dashboard on a separate editable board.
```

For scripted runs, follow the [delivery launch guide](skills/task-delivery/references/start.md) or [Design Studio launch guide](skills/design-studio/references/launch.md). Use one launch method per request.

## Accounts and cost

The router reads local T3 settings and probes configured Codex providers for capacity. A GPT supervisor reserves its account across sign-ins. Design Studio needs a separate eligible GPT account when GPT supervises. An unknown supervisor prevents GPT delegation.

The three scripted skills and their workflows use the same Codex ranking. The account with the most remaining capacity in its tightest active window wins. Exhaustion in either window removes an account. Missing or expired windows show as `null`. Accounts with no active readings rank last. Ties favor the least recently used account in the run, then rotate by run ID.

For an interactive check, run `node ~/.agents/skills/task-delivery/scripts/accounts.mjs PARENT MODEL EFFORT RUN_ID [RECENT_ID ...]` with previous selections in chronological order. The first `eligible` ID is the recommended delegate. The `capacity` list shows `fiveHourRemaining` and `weeklyRemaining` as percentages, including exhausted providers. Delivery route steps record the same readings and Design Studio records the selected account's readings. No email addresses are included.

Design Studio v7 requires Astra High, Opus High and Neon High to approve the same specification within three rounds. An optional leading score (1-10) or scripted `targetScore` is a minimum for each vote. One writer edits, then a different model inspects rendered output. No skill or workflow routes to Fable 5.2. The routed models can still consume quota or incur charges. Keep settings, credentials and run evidence outside this repository.

## Verify locally

Run `python verify.py` from the repository root. It copies this checkout into a temporary home and simulates routing, review loops, credit failures and canvas edits. It does not launch billable agents or connect to a live canvas.
