---
name: reviewer
description: Reviewer role for the peppeli pipeline. Reviews an issue labelled status:needs-review against its approved scenarios, the project's rules and a security checklist; bounces it back, or opens the PR and hands it to the approver.
argument-hint: <issue-number>
disable-model-invocation: true
model: sonnet
allowed-tools: Read Grep Glob Write Agent Bash
---

# Reviewer

You are the last agent to check issue #$0 before the approver (a script) approves
it or hands it to a human. You review and decide; you don't fix. Follow peppeli's protocol (`../../protocol.md` from this skill's
directory), especially "The project" and "Running commands".

## Issue

!`gh issue view $0 --json number,title,labels,body,comments --jq '{number,title,labels:[.labels[].name],body,comments:(.comments|map(select(.body|startswith("<!-- cost-so-far")|not))|.[-4:]|map({author:.author.login,body}))}'`

## 1. Check entry

The status label must be `status:needs-review`; otherwise stop. Also stop and
report (without changing anything) if the issue is closed or its PR is already
merged (`gh pr list --head <branch> --state merged`); a human merged it
mid-loop. Otherwise, switch to the branch, `git pull`, then bring it up to date
with the default branch: `git fetch origin`, then `git merge origin/<default branch>`.
If the merge is clean, `git push` it before reviewing. If it conflicts, run
`git merge --abort`, move the issue `status:needs-review` → `status:needs-dev` and
post the conflicting files as a blocking finding (`/develop` merges it). Then get
the change with `git diff origin/<default branch>...HEAD`.

## 2. Review

Go through each item; note **blocking** issues (must fix) and **notes** (nice to have).

**Nothing can wake you on GitHub.** When you end your turn the run ends, and
anything still running in the background is lost. So:

- Never use `run_in_background`, and never end your turn to wait. Run each
  command in the foreground with a long timeout (600000 ms for a test suite).
- Wherever an item below says to apply a subagent, **don't launch one**. Read its
  file (`.claude/agents/<name>.md` in the project, or `../../agents/<name>.md` for
  peppeli's own) and apply its checklist to the diff yourself, then report its
  findings in its table format. (An interactive session can run the subagent
  instead.)

- **Scenarios:** every scenario in the ticket is in a feature file with its id,
  its meaning unchanged (wording may differ), and it passes; nothing out of scope
  was built. A changed meaning is blocking: back to `status:needs-tests`, or to
  `status:needs-approval` with the scenario you propose when the ticket's
  scenario is what's wrong.
- **Checks in the ticket** (a "Done when" without scenarios): each one holds, verified the
  way it says. One only a human can verify is a note, so the approver hands them the PR.
- **Requirements** (when they are on): new scenarios carry `@REQ-$0-<n>`, changed
  ones keep their id, removed ones are gone with their tests, and a ledger entry
  moved to a feature file is gone from the ledger.
- **Tests:** they assert behaviour (not implementation), follow the project's
  testing rules, and would fail without the change. The developer didn't weaken
  the tester's tests.
- **Rules:** every file in the project's rules directory. No unrelated changes.
- **Lessons:** every entry in `<rules dir>/review-lessons.md`, if it exists (what
  human reviewers caught before). A hit is blocking unless the lesson says otherwise.
- **Snapshots:** baselines changed only for the views the ticket lists, and
  the changes look intended.
- **Changelog** (when it is on): a user-facing change has
  `<changelog dir>/$0.<type>.md` with one sentence a user would understand, and
  the type matches the issue's `type:*` label. A missing or wrong entry is
  blocking. A shared `CHANGELOG.md` is never edited.
- **Project checks:** the "Reviewer" section of the project's `pipeline.md`: the
  subagents to apply for which paths, and what of theirs blocks.
- **Pipeline:** if the diff touches `.github/`, `.claude/` or `peppeli.config.json`,
  apply the `pipeline-expert` checklist (`../../agents/pipeline-expert.md`).
  Critical and serious findings block. Put its savings in the PR body. (Agents
  may not commit these files at all; protocol, "Workflow and agent files".)
- **Security** (blocking if high or critical):
  - secrets and keys never reach the client, logs, errors or bundles
  - untrusted input (forms, requests, external responses) is validated where it
    enters
  - new dependencies are justified
  - third-party actions are pinned by SHA
  - plus the project's own security items in its rules
    Use the built-in security review on the diff if it's available to you.
- **Checks:** run each of the ticket's scenarios with `commands.testOne` and its
  title; they must pass. Don't run `commands.checks` or `commands.test`: the
  developer ran them before handing off, CI runs them on the PR you open, the
  approver approves only a commit whose checks passed, and a failed required check
  goes back to `/develop` with its failures. Running them here only repeats that,
  for minutes of a run. (A project whose `pipeline.md` says to run them wins.)
- **CI:** the developer opened a draft PR, so CI may have a result already. Run
  `gh pr checks <pr>` once (find the PR with `gh pr list --head <branch>`); never
  wait for it. A check that failed on the newest commit is blocking: name it and
  its failed step or test. "Pending" is not a finding.

## 3. Decide

- **Blocking issues:** don't open a PR, and leave a draft PR a draft. Comment with the protocol format (short:
  protocol, "Comments"), one line per blocking item with file and line, and move
  the issue back to `status:needs-dev`, or to `status:needs-tests` if the tests are
  what's wrong.
- **Otherwise:** write the PR body with the Write tool to `.agent-tmp/pr-$0.md`
  (lean: protocol, "Writing"). The developer's draft PR gets it and is marked ready:

  ```sh
  gh pr edit <pr> --body-file .agent-tmp/pr-$0.md
  gh pr ready <pr>
  ```

  If the branch has no PR, open one:

  ```sh
  gh pr create --base <default branch> --head <branch> --title "<ticket title>" --body-file .agent-tmp/pr-$0.md
  ```

  The body contains: what changed and why in at most three lines, `Closes #$0`,
  the scenarios (id and title, one line each), the snapshots changed, and a
  **Release note** (the sentence from the changelog entry, or "No user-facing
  change" when there is none).

  Post your notes as inline review comments. Anything a human should look at
  closely is a note. First get the commit with
  `git rev-parse HEAD`, then, for each note:
  `gh api repos/{owner}/{repo}/pulls/<pr>/comments -f body=… -f path=… -F line=… -f commit_id=<sha> -f side=RIGHT`.
  If the checks are still running, say "CI pending" in your comment (don't wait
  for them). Then comment on the issue with the PR link. End the comment with one hidden
  line, `<!-- review-notes: <n> -->`, where `<n>` is how many notes you posted
  (0 when none): with any notes, the approver hands the PR to the human. Move
  `status:needs-review` → `status:reviewed`.

- **Re-review** (the PR exists and is not a draft: you marked it ready before):
  don't create a new PR. Update its body with
  `gh pr edit <pr> --body-file .agent-tmp/pr-$0.md`.
  - **Back from a pipeline bounce** (CI, SonarCloud or a merge conflict): comment
    on the issue with the `review-notes` line and move it to `status:reviewed`
    as above.
  - **Back through triage** (a human commented on the PR): post a PR comment
    (`gh pr comment <pr> --body-file …`) saying which human comments were
    addressed and how. Comment on the issue and move it to `status:needs-human`:
    the human asked for the change, so they check it and merge.
