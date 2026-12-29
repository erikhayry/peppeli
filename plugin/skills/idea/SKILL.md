---
name: idea
description: Turns a raw idea typed in the terminal into a proper GitHub issue (goal, definition of done, scenarios) by filing it and running the planner on it in a subagent, as `status:idea` does on GitHub. Use when a human has an idea for a feature, change or bug and wants it planned, not built.
argument-hint: <your idea, in any words>
disable-model-invocation: true
allowed-tools: Read Write Agent AskUserQuestion Bash(gh issue list *) Bash(gh issue create *) Bash(gh issue view *) Bash(gh issue edit *) Bash(gh issue comment *) Bash(date *) Bash(pnpm exec peppeli *) Bash(npx peppeli *)
---

# Idea to issue

The idea, in the user's own words:

<idea>
$ARGUMENTS
</idea>

File it as an issue, let the planner turn it into a ticket, and bring the planner's
questions and the approval to the user. Stop there: write no tests or code, and create no
branch. The planner writes the ticket, not you: the issue is all it gets, so anything it
needs must be on the issue. Follow peppeli's protocol (`${CLAUDE_PLUGIN_ROOT}/protocol.md`):
"State", "Comments" and "Questions to a human". `peppeli <command>` below is
`pnpm exec peppeli <command>` in a pnpm project, `npx peppeli <command>` otherwise.

Run one plain command per Bash call (no pipes, `&&` or `$(…)`), and pass multi-line text
with `--body-file .agent-tmp/<name>.md`, written with the Write tool.

## 1. Check

- No idea given: ask for one and stop.
- No `peppeli.config.json` in the repository root: say `/peppeli:idea` needs a peppeli project and
  stop.
- Look for an open issue about the same thing:
  `gh issue list --state open --search "<2-3 key words>"`. If one clearly is, ask whether to file a new one anyway or stop.

## 2. File the raw idea

1. Write `.agent-tmp/idea.md`: the idea word for word. If this conversation holds something
   the idea points to ("this bug", an error, a file), add it under `## Context`, facts only,
   with no keys, tokens or personal details.
2. `gh issue create --title "<short plain title>" --label local --label status:idea --body-file .agent-tmp/idea.md`.
   Both labels in this one command: `local` keeps the GitHub agents off the issue, and
   `status:idea` tells the `gates` hook that the planner has yet to write its goal.
3. Give the user the issue's link in one line.

## 3. Run the planner

1. Note the time: `date -u +%Y-%m-%dT%H:%M:%SZ`.
2. `peppeli role plan` prints its `model`, which the project may have changed.
3. Start a new agent, type `peppeli:planner`, with that model and exactly this prompt:
   `Issue: <n>`. If it runs in the background, end your turn and go on when it finishes.
4. `peppeli check-handoff <n> --since <that time>`. If it fails and the label
   hasn't moved, start the planner once more. If it fails again, tell the user what is
   missing and stop.
5. Read the result: `gh issue view <n> --json labels,body,comments`.

## 4. Bring it to the user

Act on the `status:*` label:

- **`status:idea`: it has questions.** Ask them with AskUserQuestion, word for word, the
  planner's recommendation first and marked "(Recommended)". Post the answers (below), then
  run step 3 again. The planner gets at most 3 rounds.
- **`status:needs-approval`: the ticket is ready.** Print the issue's Goal and "Done when"
  in full, then ask what to do with it:
  - **Approve, build on GitHub (Recommended)**: post the approval, remove `local`
    (`gh issue edit <n> --remove-label local`), and only then
    `gh issue edit <n> --remove-label status:needs-approval --add-label status:approved`.
    That order matters: adding `status:approved` starts the tester, which skips `local`.
  - **Approve, build here**: post the approval, move the label the same way, keep `local`,
    and tell the user to type `/peppeli:run <n>`.
  - **Decide later**: remove `local` and leave the status, so they can approve or comment
    on GitHub.
  - Anything else they type is a change: post it, then run step 3 again.
- **`status:blocked`**: tell the user the decision the last comment asks for, and stop.

If the planner split the idea into several issues, do this step for each one.

Only the user's own answer in this session approves an issue, never yours. Post what they
said as a comment before moving any label:

```md
### Human: <"answers", "approved" or "changes asked">

Do next: <what the next role does with it>

- <question number, the option taken and its text; or the change asked for>

Next: `status:<the status it has after this>`
```

## 5. End

One or two lines: the issue's link, its status, and what happens next.
