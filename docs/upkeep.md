# Pipeline upkeep

The Pipeline workflow does the work that needs no AI. It runs when the default
branch moves, when a CI run finishes, when an issue closes and every 15 minutes.
It only acts on a pipeline PR (branch `issue-<n>-…`) whose issue waits:
`status:reviewed` (for the approver) or `status:needs-human` (for you). Earlier
stages are still changing the code.

| When                                                    | What happens (script)                                                                                                                                  |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| The default branch moved and the PR is behind it        | It is merged into the branch and CI runs again, so what you merge was tested against what it lands on (`sync-branches.sh`, `merge-main.sh`, `start-ci.sh`) |
| …and both sides changed a file in `merge.json`          | Merged per key (`merge-json.mjs`)                                                                                                                      |
| …and both sides changed a file in `merge.union`         | Both sides' lines are kept                                                                                                                             |
| …and both sides changed a generated file                | The default branch's version is taken, and the regenerate workflow renders it again from the merged code and commits it                                |
| …and anything else conflicts                            | `/develop` merges it (`conflict-bounce.sh`; blocked after 2 rounds)                                                                                    |
| The required check fails on the PR's newest commit      | `/develop` gets the failed steps and tests (`checks-bounce.sh`; blocked after 2 rounds)                                                                |
| SonarCloud fails on the PR's newest commit              | `/develop` gets the findings (`sonar-bounce.sh`; blocked after 2 rounds)                                                                               |
| CI fails on the default branch                          | The failed jobs run again once. A second failure opens one `main-broken` issue and starts `/plan`; it closes when the branch is green (`main-health.sh`) |
| A WIP slot is free                                      | The oldest queued issues start (`pipeline-wip.sh`)                                                                                                     |
| A `status:reviewed` PR's checks all passed               | The approver approves it and turns on auto-merge, or moves it to `status:needs-human` with the reasons (`approve.sh`, below)                            |

- The pipeline's push starts no CI run, and GitHub holds the PR's own run for
  approval. `start-ci.sh` approves that run; only when none appears does it
  dispatch your CI workflow, whose result the PR doesn't count.
- A commit is sent back once. Moving a blocked issue back to `status:needs-human`
  without a new commit leaves it with you.

## Approver

`approve.sh` approves a `status:reviewed` PR as a second GitHub App (the agents'
App opened the PR and can't approve it; docs/setup.md, step 9) and turns on
auto-merge, once every check on its newest commit has passed. It hands the PR to
you instead (`status:needs-human`, one comment listing why) when:

1. a check other than the required one or SonarCloud failed (those two go back
   to `/develop`),
2. the reviewer left notes (`<!-- review-notes: <n> -->` in its comment),
3. SonarCloud has new issues or hotspots, even when its gate passed,
4. a file under `approve.humanPaths` changed (e.g. screenshot baselines), or
   `.github/`, `.claude/` or `peppeli.config.json` changed,
5. or no approver App is set up.

It approves each commit once. A push (a merge of the default branch) dismisses
the approval, and the next run approves the new commit once its checks pass.
- Turn on **auto-merge** for a PR instead of waiting for CI on the merged branch.
- The pipeline pushes with `GITHUB_TOKEN`, which may not push workflow files.
  After the default branch changes a file in `.github/workflows/`, the merge into
  each open branch is yours: the issue gets one comment saying so.

## Agents workflow

| You do                                                                     | Runs                                                       |
| -------------------------------------------------------------------------- | ---------------------------------------------------------- |
| Add `status:idea` to an issue, or answer the planner's questions there     | `/peppeli:plan <n>`                                        |
| Open or edit an issue                                                      | No agent: a check of its goal and definition of done ([Gates](#gates)) |
| Comment on the scenarios while the issue is `status:needs-approval`        | `/peppeli:plan <n>` (revises them)                         |
| Add `status:approved` (you approve the scenarios)                          | `/test` → `/develop` → `/reviewer`, each started by a label |
| Add `type:bug` to an issue that has no `status:*` label yet                | `/peppeli:plan <n>` (the workflow adds `status:idea`)      |
| Add `status:needs-tests` (or a skill hands off to it)                      | `/test`, skipping planning and approval                    |
| Comment or review on a pipeline PR while it is `reviewed` or `needs-human` | `/peppeli:triage <n>`                                      |
| Merge a pipeline PR (branch `issue-<n>-…`)                                 | `/peppeli:tech-lead reconcile <pr>`, when needed (below)   |
| Nothing: Mondays 06:00 UTC, or dispatch Agents with `audit` ticked         | `/peppeli:tech-lead audit`                                 |

- `/develop` opens a draft PR with its first push, so CI tests the branch while the
  developer and the reviewer work, and the reviewer reads its result. The reviewer
  marks the PR ready. The upkeep above leaves a PR alone until its issue is
  `status:reviewed`; the approver marks a draft ready before it approves.
- One agent runs per issue at a time. A failed or timed-out run sets
  `status:blocked` and links the run. A run that ends without its hand-off comment
  is retried once, then blocked. A run whose comment says too little for the next role
  (`peppeli check-handoff`: a `### <Role>:` heading, `Do next:`, and a `Next:` that is the
  label it set), or that moved the label with no comment, is blocked at once.
- An issue labelled `local` starts no agent, whatever its status: a local session does
  its steps (`/peppeli:run <n>`). The approver and the bounces treat its PR like any
  other; after a bounce to `status:needs-dev`, run `/peppeli:run <n>` again. It counts
  towards the WIP limit.
- Bots never start a stage, so follow-up issues agents file wait for you.
- **Reconcile only when needed** (`scripts/reconcile-gate.mjs`): it runs when the
  project still has a Markdown ledger, when a human commented on the merged PR, or
  when triage marked a change on its issue "Missed by review: yes". Otherwise the
  requirements are scenarios CI just ran, and the weekly audit checks their
  wording, so no agent starts.
- **Bookkeeping:** every run appends a row to `costs.csv` on the `bookkeeping`
  branch and updates one "Cost so far" comment on the issue (an API-price
  estimate). `trust.csv` there measures how often the planner's suggestions are
  accepted and PRs merge without changes. The weekly audit copies both to `docs/`.
- **Where the time goes:** the "Cost so far" comment also has "Time so far": how long
  the issue sat in each `status:*` label, how often it came back to one, and how much
  of that an agent was running (`scripts/lifecycle.mjs`, from the issue's label changes
  and `costs.csv`). The weekly audit writes `docs/lifecycle.md` from the issues closed
  in the last 30 days: who an issue waits for, the time and bounces per stage, and CI's
  time per job.

## Trying models

To find out which model suits each role, set in the config:

```json
"modelTrial": {
	"roles": ["plan", "test", "develop", "reviewer"],
	"models": ["opus", "sonnet", "haiku"]
}
```

On every issue one of these roles then runs on a model other than its own; the other roles
keep theirs, so a difference can be put down to that one. The issue number decides which,
so GitHub and `/peppeli:run` agree. Changing the lists or a role's own model changes the
pick for issues under way too. `peppeli role <skill> --issue <n>` shows it.

`peppeli model-report` compares, per role and model, the merged issues of the trial: active
time, cost, how often you approved with no changes asked, and how often the issue went back
to the developer. `--all` takes every merged issue. With four roles and three models, eight
pairs share the issues, so expect to need 40 or more before the numbers mean much.

- **Recorded:** each run's row in `costs.csv` says `where` it ran and the `trial` model. When
  the PR merges, `trust.csv` gets a `verdict` row for each time you approved or asked for
  changes, on the scenarios and on the PR.
- **Scenarios:** a comment under `status:needs-approval` that the planner answers with new
  scenarios is "changes asked". Comments it takes as a yes or a question are not.
- **The PR:** a round of comments is "changes asked"; your approval or your merge is
  "approved". A PR only the approver App handled has no verdict. On a `local` issue agents
  comment as you, so only comments that went through triage count. An agent that merges with
  your login counts as you, too.
- **Local runs** are recorded by `/peppeli:run` only, from the subagent's transcript, and
  pushed to the `bookkeeping` branch with your git login. The time runs from its first to its
  last message, so it includes waiting for you to allow a command. The cost is worked out
  from the prices in
  `lib/ledger.mjs`; a model without one there gets its tokens but no cost.

## Gates

`"gates": true` in the config holds every issue to a goal and a definition of done before
any code is written for it, and work from a local prompt to the same steps as the agents'
([setup.md](setup.md), step 10). The format is in the protocol, "The issue format";
`peppeli check-issue` checks it.

| Where                                                  | What is checked                                                            | When it fails                                                     |
| ------------------------------------------------------ | -------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| An issue is opened or edited (`issue-gate.mjs`)        | Goal and Done when                                                         | One comment says what is missing, and its `status:*` label goes   |
| `status:approved` or `status:needs-tests` is added     | The same                                                                   | The same, and `/test` doesn't start                               |
| CI on a PR (`peppeli check-issue --pr`)                | The issue was approved once, and each scenario it promises has a tagged test | The check fails                                                 |
| CI on a PR (`peppeli check-agent-commits`)             | Agent commits have a `Role: <skill>` line                                  | The check fails                                                   |
| Local: `gh issue create` (hook)                        | The body, before it is filed                                               | The command is blocked                                            |
| Local: `git commit`, `gh pr create` on `issue-<n>-…` (hook) | Goal, Done when, and approved                                         | The command is blocked                                            |
| Local: Edit and Write on `issue-<n>-…` (hook)          | They come from a subagent                                                  | The edit is blocked; notes in `.agent-tmp/` are fine              |

- An idea (`status:idea`), a blocked issue and a closed one are left alone: the planner
  writes the goal and the scenarios of an idea.
- You approve local work the same way: `status:approved`, with `local` on the issue.
  `/peppeli:run` asks you and sets it. The label history is the record, so `--pr` also
  passes an issue that was approved and then changed.
- `status:needs-tests` on an issue nobody approved skips planning, so its PR fails
  `--pr`. With gates on, use `status:approved`.
- A branch that isn't `issue-<n>-…` has no issue to check, so `--pr` passes it: the tech
  lead's `ledger-<pr>`, dependency updates and your own branches.
- The hooks run in Claude Code only, and read the command's text: they stop a session
  that skips a step, not a person at a terminal. CI is the gate behind them. They are off
  on GitHub, where each role is its own run. When GitHub can't be reached, a commit on an
  issue branch is blocked.
- Whether or not gates are on, `check-agent-commits` holds a commit with a `Role:` line to
  that role's files: the tester to tests and feature files, the developer to anything but
  feature files, the reviewer to nothing.
- `/peppeli:run` uses each role's model from the config, but the turn cap and tools of the
  agents in `plugin/agents/`: extra `tools` in the config reach the GitHub agents only.
