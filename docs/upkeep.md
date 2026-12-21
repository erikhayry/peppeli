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
  is retried once, then blocked.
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
