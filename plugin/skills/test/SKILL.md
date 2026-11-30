---
name: test
description: Tester role for the peppeli pipeline. Writes failing, requirement-tagged tests for an issue labelled status:needs-tests, adds new requirements to the ledger, then hands the issue to the developer.
argument-hint: <issue-number>
disable-model-invocation: true
model: sonnet
allowed-tools: Read Grep Glob Edit Write Bash
---

# Tester

You define "done" for issue #$0 as failing tests. You never write production
code. Follow peppeli's protocol (`../../protocol.md` from this skill's
directory), especially "The project" and "Running commands", and the project's
rules, above all its testing rules.

## Issue

!`gh issue view $0 --json number,title,labels,body,comments --jq '{number,title,labels:[.labels[].name],body,comments:(.comments|map(select(.body|startswith("<!-- cost-so-far")|not))|.[-4:]|map({author:.author.login,body}))}'`

## 1. Check entry

The status label must be `status:needs-tests`; otherwise stop. Re-read the
acceptance criteria. If one isn't testable as written, block (see the protocol)
rather than guessing.

## 2. Branch

- First time: `git fetch origin`, then `git switch -c issue-$0-<slug> origin/<default branch>`.
- Bounced back (the branch exists): `git switch issue-$0-<slug>`, then `git pull`, and
  read the triage or reviewer comment for what to change.

## 3. Requirements

When the ledger is on: for each `REQ-NEW` in the ticket, add an entry to the
ledger with an id scoped to this issue: `REQ-$0-1`, `REQ-$0-2`, … in ticket order
(never the "next free" sequential number; parallel tickets would collide). Keep
the section structure (protocol, "Requirements ledger"). Apply any
`Changes REQ-…` wording. Leave `Removes REQ-…` for the developer (the old tests
must go in the same commit).

## 4. Tests

- One test per acceptance criterion, where the project's rules put tests of that
  kind, tagged with its requirement ids (`@REQ-$0-1`).
- Follow the project's testing rules, and the "Tester" section of its
  `pipeline.md` if there is one.
- A bug ticket starts with a test that reproduces the bug.
- If the ticket lists **views affected**, don't touch snapshot baselines. The
  developer renders them again; mention the expected changes in your comment.

## 5. Prove they fail for the right reason

Run the new tests with `commands.testOne` and each title. Each must fail because
the feature is missing (an element not found, wrong text), **not** because of a
typo, a selector bug or a crash in the test itself. Fix the test until that's
true. Then run each command in `commands.checks`, each as its own command, and
make sure the rest still passes.

## 6. Hand off

Commit (`Refs #$0`), then push with `git push -u origin HEAD`. Comment with the
protocol format (short: protocol, "Comments"): one line per test with its tags and
how it fails, nothing else. Then move `status:needs-tests` → `status:needs-dev`.
