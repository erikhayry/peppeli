---
name: run
description: Runs an issue through the peppeli pipeline locally, from plan to PR, with each role (planner, tester, developer, reviewer) in its own subagent with a fresh context. Use instead of the GitHub agents when a human wants to work on an issue on their machine.
argument-hint: <issue-number>
disable-model-invocation: true
allowed-tools: Read Agent AskUserQuestion Write Bash(gh issue view *) Bash(gh issue edit *) Bash(gh issue comment *) Bash(gh pr list *) Bash(git branch *) Bash(git status *) Bash(date *) Bash(pnpm exec peppeli *) Bash(npx peppeli *)
---

# Local run

You take issue #$0 through the pipeline by starting one subagent per role. You write no
code, no tests and no scenarios, and you decide nothing a role or the human decides.
Follow peppeli's protocol (`${CLAUDE_PLUGIN_ROOT}/protocol.md`): "State", "The issue
format", "Comments" and "Questions to a human".

**The issue is the only memory.** A role gets the issue number and the branch from you,
nothing else: no summary, no hint, no finding of an earlier role. If a role can't go on
with what the issue says, that is a fault in the issue: its comments must say more.

## 1. Start

- `$0` must be the number of an open issue; otherwise stop and ask for one
  (`/peppeli:plan "<idea>"` makes one). The working tree must be clean
  (`git status --short`); if it isn't, stop and say so.
- Add the `local` label first, in a command of its own
  (`gh issue edit $0 --add-label local`), before any `status:*` label changes. With it
  the GitHub agents leave the issue alone.

## 2. One role at a time

Read the issue's `status:*` label (`gh issue view $0 --json labels,state`) and act on it:

| Label                                     | Do                                                       |
| ----------------------------------------- | -------------------------------------------------------- |
| none, `status:idea`                       | the planner: agent `peppeli:planner`, skill `plan`       |
| `status:needs-approval`                   | ask the human (step 3)                                   |
| `status:approved`, `status:needs-tests`   | the tester: agent `peppeli:tester`, skill `test`         |
| `status:needs-dev`                        | the developer: agent `peppeli:developer`, skill `develop` |
| `status:needs-review`                     | the reviewer: agent `peppeli:reviewer`, skill `reviewer` |
| `status:reviewed`                         | stop: the approver takes over (step 4)                   |
| `status:needs-human`                      | the triage (agent `peppeli:triage`, skill `triage`) if a human commented on the PR since the last agent comment; otherwise stop |
| `status:blocked`                          | stop, and tell the human the decision the last comment asks for |

To start a role:

1. Note the time: `date -u +%Y-%m-%dT%H:%M:%SZ`.
2. `peppeli role <skill> --issue $0` prints its `model`, which the project may have changed,
   or which this issue tries on the role (`modelTrial`). Pass it as the Agent tool's
   `model` when it is one the tool takes (`opus`, `sonnet`, `haiku`).
3. Start the agent and wait for it. The prompt is exactly `Issue: $0`, plus
   `Branch: <issue-$0-…>` when that branch exists (`git branch --list "issue-$0-*"`).
   Start a new agent each time; never continue an earlier one.
4. Run `peppeli record-run $0 <skill> --since <that time>`: it adds the run to the ledger
   when the project tries models. When it fails, tell the human at the end and go on.
5. Run `peppeli check-handoff $0 --since <that time>`. If it fails, start the same role once more only when
   the label hasn't moved; otherwise, or when it fails again, stop and tell the human
   what the comment lacks. Never write the comment for the role.

Stop when an issue comes back to the same label for the third time, and ask the human.

## 3. The human's part

- **Questions** (the planner's comment ends in `status:idea`, or a role blocked with a
  question): ask them with AskUserQuestion, word for word, the recommendation first.
- **Approval** (`status:needs-approval`): show the issue's "Done when" and ask "Approve
  (Recommended)" or what to change.

Write what the human said to the issue before you go on, with `--body-file
.agent-tmp/answer.md`:

```md
### Human: <"answers" or "approved" or "changes asked">

Do next: <what the next role does with it>

- <each question's number, the option taken and its text>

Next: `status:<status>`
```

An answer leaves the label as it is, and the planner runs again. An approval moves
`status:needs-approval` → `status:approved`; only the human's own yes in this session
counts, never yours. If they want changes, the planner runs again.

## 4. End

Say in one or two lines where the issue stands and link the PR. Never merge it, also not
as admin: the approver App merges it once its checks pass, as it does for the agents. A
PR that comes back (`status:needs-dev` after a failed check) is picked up by running
`/peppeli:run $0` again.
