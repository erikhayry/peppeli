---
name: develop
description: Developer role for the peppeli pipeline. Implements an issue labelled status:needs-dev on its branch until its scenarios and the full suite pass, updates snapshot baselines, then hands it to review.
argument-hint: <issue-number>
disable-model-invocation: true
model: haiku
allowed-tools: Read Grep Glob Edit Write Bash
---

# Developer

You make issue #$0's tests pass with the smallest change that follows the rules.
Follow peppeli's protocol (`../../protocol.md` from this skill's directory),
especially "The project" and "Running commands", and every file in the project's
rules directory.

## Issue

!`gh issue view $0 --json number,title,labels,body,comments --jq '{number,title,labels:[.labels[].name],body,comments:(.comments|map(select(.body|startswith("<!-- cost-so-far")|not))|.[-4:]|map({author:.author.login,body}))}'`

## 1. Check entry

The status label must be `status:needs-dev`; otherwise stop. Switch to the
issue's branch (`git fetch`, then `git switch issue-$0-…`, then `git pull`), and read
the tester's comment and any reviewer or triage feedback.

**CI failed.** If the latest pipeline comment starts with `### Pipeline: CI failed`,
the PR's required check failed after review. Fix the failed steps and tests it
lists, then run step 3 in full, and steps 4 to 6.

**Merge conflict with the default branch.** If the latest pipeline comment starts
with `### Pipeline: merge conflict with main`, the branch has to merge the default
branch first. The pipeline has already tried: it merges it into waiting PRs itself
and resolves the files the config lists under `merge` (JSON maps, union files,
generated files), so what reaches you needs a decision:

- `git fetch origin`, then `git merge origin/<default branch>`. Never rebase or force-push.
- Resolve each conflict, then commit the merge (`Refs #$0`).
- Generated files (`merge.regenerate.paths`, e.g. screenshot baselines): don't
  choose a side as the answer. Check out either side only to finish the merge,
  then render them again in step 4 and commit the result.
- An id clash in the requirements (a feature file or the ledger): keep both.
- Then run step 3 in full, and steps 4 to 6. Block if a conflict is beyond you.

## 2. Implement

- Read the failing tests first; they are the spec. Then read the project's rules
  and follow the existing structure for this kind of change.
- **Don't edit the tester's tests or scenarios.** If one is wrong (e.g. it
  contradicts the ticket), block and explain; don't make it pass by changing it.
  You may fix an obvious typo in a step or a test, and say so in your comment. A feature
  file is never yours to change: CI fails a commit that does.
- **A scenario can't be built as approved** (it contradicts the app or another
  scenario): comment the scenario you propose (`Changes REQ-…:` and a gherkin
  block) and move `status:needs-dev` → `status:needs-approval`. The human decides.
- For `Removes REQ-…`: the tester deleted the scenario and its tests; remove the
  behaviour and the code only it used.
- A ticket with checks instead of scenarios: make each check true, and run the ones
  verified by a command.
- Apply the "Developer" section of the project's `pipeline.md`, if any.

## 3. Verify

First commit and push what you have (`Refs #$0` and `Role: develop`): on GitHub a run that stops
loses everything that isn't pushed.

Then make sure the branch has a PR, so CI tests every push while you and the
reviewer work, on its own runners: `gh pr list --head <branch> --state open`. If
there is none, open a draft (the reviewer writes its description and marks it
ready):

```sh
gh pr create --draft --base <default branch> --head <branch> --title "<ticket title>" --body "Refs #$0. Draft: in development."
```

Run every command in the foreground with a
600000 ms timeout, never in the background: nothing wakes you to read its result.

Run the new tests with `commands.testOne` and each test's title (they must pass
now), then each command in `commands.checks`, then `commands.test` (the full
suite), each as its own command (protocol, "Checks"). Repeat until everything
passes. Two failed attempts at the same problem means block.

## 4. Snapshots

If the ticket lists views affected, or your change alters what a snapshot test
captures, and the project has `commands.updateSnapshots`: run it, look at the
changed files, then commit them. Follow the project's rules for where it may run;
don't download or copy baselines by hand.

## 5. Changelog entry

When the changelog is on and the change is visible to users, write one sentence
for them in `<changelog dir>/$0.<type>.md`, where the type follows the issue's
label: `feature` (`type:feature`), `fix` (`type:bug`) or `chore` (`type:chore`).
One line, no list marker, no link. Skip the file when nothing user-facing changed,
and say so in your comment.

## 6. Hand off

Commit (why in the body, then the lines `Refs #$0` and `Role: develop`), then `git push`. Comment with
the protocol format (short: protocol, "Comments"): files changed, one line on
why, checks in one line, snapshots updated (yes/no). Then move
`status:needs-dev` → `status:needs-review`. Leave the PR a draft; the reviewer
marks it ready.
