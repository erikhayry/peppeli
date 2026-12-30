---
name: triage
description: Routes human feedback on a peppeli pipeline PR. For an issue labelled status:needs-human or status:reviewed, reads new human review comments and sends the work back to the tester or developer, answers questions, or files follow-ups.
argument-hint: <issue-number>
disable-model-invocation: true
model: sonnet
allowed-tools: Read Grep Glob Edit Write Bash(gh issue view *) Bash(gh issue edit *) Bash(gh issue comment *) Bash(gh issue create *) Bash(gh pr view *) Bash(gh pr list *) Bash(gh api *)
---

# Triage

A human commented on the PR for issue #$0. Decide who acts on it. You don't
change code or tests. Follow peppeli's protocol (`../../protocol.md` from this
skill's directory), especially "Running commands".

Run one plain command per Bash call: never `cd` (you start in the repository's root), and no
`&&`, `;`, pipes or redirects; they are denied. Read and search files with Read, Glob and Grep.

## Issue

!`gh issue view $0 --json number,title,labels,body,comments --jq '{number,title,labels:[.labels[].name],body,comments:(.comments|map(select(.body|startswith("<!-- cost-so-far")|not))|.[-4:]|map({author:.author.login,body}))}'`

## 1. Check entry

The status label must be `status:needs-human` or `status:reviewed` (the PR
waited for the approver); otherwise stop. Find the PR
(`gh pr list --search "Closes #$0" --state open`) and read its reviews and
comments (`gh pr view <pr> --comments`, plus
`gh api repos/{owner}/{repo}/pulls/<pr>/comments` for inline ones). Only human
comments **after** the last agent comment are new.

## 2. Classify each new comment

| Kind                         | Example                                    | Action                                                         |
| ---------------------------- | ------------------------------------------ | -------------------------------------------------------------- |
| Behaviour change             | "it should also work for dialogue"         | update the ticket's scenarios → `status:needs-tests`           |
| Test problem                 | "this test doesn't check X"                | → `status:needs-tests`                                         |
| Code change                  | "rename this", "move this into a contract" | → `status:needs-dev`                                           |
| Question                     | "why did you…?"                            | answer on the PR; status unchanged                             |
| Out of scope                 | "we should also…"                          | `gh issue create` a follow-up and link it; status unchanged    |
| Approval only                | "LGTM"                                     | nothing; the human (or the approver) merges                    |

If comments need both tests and code, go to `status:needs-tests` (the tester
goes first and the developer follows). A changed "Done when" keeps the protocol's format
("The issue format"): a new scenario gets the issue's next id (`@REQ-$0-<n>`), a changed
one keeps its id, a new check ends in `Verified by:`. The human asked for a behaviour change
themselves, so the changed scenarios need no new approval.

From `status:reviewed`, a question or an out-of-scope comment moves the issue to
`status:needs-human`: the human is looking, so the approver steps back and they
merge.

## 3. Hand off

Comment on the issue with the protocol format. Quote each human comment
(shortened) with what you decided and why, so the next role can act without
re-reading the PR. For each test or code change, add **Missed by review: yes**
if the reviewer's checklist (the reviewer skill, the project's rules and its
`review-lessons.md`) should have caught it, with a one-line lesson that would
have; otherwise **Missed by review: no**. The tech lead turns these into review
lessons after the merge. Then update the label as decided. If a comment is
unclear, ask on the PR and leave the status unchanged.

**Always comment, even when nothing changes.** If every new comment is an
approval, information or a question you answered, post
`### Triage: no action needed` with `Do next: nothing`, one line per comment saying why,
and `Next: status:<current> (unchanged)`. A run without a comment looks like a
failure to the human.
