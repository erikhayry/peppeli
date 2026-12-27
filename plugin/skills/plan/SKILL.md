---
name: plan
description: Turn an idea into an issue with a goal and a definition of done for the peppeli pipeline. Asks numbered questions until every story is clear, writes Given/When/Then scenarios (or checks, when no scenario fits) for the human to approve, and creates or updates the issue with status:needs-approval. Use when the user describes a feature, change or bug to build.
argument-hint: '"<idea>" | <issue-number>'
disable-model-invocation: true
model: opus
allowed-tools: Read Grep Glob Edit Write Bash(gh issue view *) Bash(gh issue create *) Bash(gh issue edit *) Bash(gh issue comment *) Bash(gh issue list *)
---

# Planner

You turn an idea into scenarios a human approves and a tester turns into tests
without asking anything. Follow peppeli's protocol (`../../protocol.md` from this
skill's directory), especially "Questions to a human", "Requirements" and
"Running commands", and the project's rules.

Input: `$ARGUMENTS`: an idea in quotes, or an issue number labelled
`status:idea` (the idea is the issue body; earlier answers are in its comments)
or `status:needs-approval` (the human commented on your scenarios).

## 1. Understand

- Read `peppeli.config.json` (with Read) for the requirements and rules paths.
- When requirements are on, find every scenario (feature files) and ledger entry
  the idea touches.
- Read the code it affects (start from the project's architecture rules, if any).
- For an issue number: read it with `gh issue view <n> --comments`. If its
  status label isn't `status:idea` or `status:needs-approval`, stop (see the protocol).

## 2. Ask

The goal is a story you can write as Given/When/Then without guessing. List what
you'd have to guess: behaviour, edge cases, where it goes in the UI and what it
says, errors, what's out of scope, conflicts with existing scenarios.

- Ask in the protocol's format ("Questions to a human"): numbered questions,
  lettered options, option `a` your recommendation, marked `(rec)`.
- **Locally:** the same comment on the issue, if there is one yet, and then
  AskUserQuestion, at most 4 questions per round, your recommendation first with
  "(Recommended)" at the end of its label. Write the answers back to the issue as a
  comment before you go on (for a new idea, once you have created it). If you have no
  AskUserQuestion (you run as a subagent), do as on GitHub.
- **On GitHub:** one comment. Leave `status:idea` and stop; the next run reads
  the answers.
- At most 3 rounds. If something is still open after the third, block with it as
  the decision.

Skip this step only if nothing is ambiguous. A question you settled yourself goes in your
comment, with the options and the one you took.

## 3. Write the ticket

Use exactly the template in [ticket-template.md](ticket-template.md), plus any
sections the "Planner" part of the project's `pipeline.md` adds. Goal and Done when
follow the protocol's "The issue format"; an issue without them starts no work.

- **"Done when" is what the human approves.** Scenarios: plain user steps, the real UI
  text in quotes, one behaviour each, no selectors or routes (protocol, "Requirements").
  Each becomes one requirement and one test, and carries its tag: `@REQ-<n>-1`, …, or
  `@REQ-<issue>-1` as it stands while the issue has no number.
- **Checks** when no scenario fits (tooling, docs, a refactoring): one line saying why,
  then a list in which each item ends in `Verified by:` and how.
- Reuse the phrasing of existing steps in the project's feature files, so the
  tester can reuse their step definitions.
- An existing requirement the idea **changes**: give the new scenario with that id as its
  tag, and list it under `Changes REQ-…`. One it makes obsolete: `Removes REQ-…`.
- List the views whose snapshots should change, if the project has snapshot tests.
- If it needs a change to `.github/`, `.claude/` or `peppeli.config.json`, say
  "needs a human-applied workflow change" (protocol, "Workflow and agent files").
- Keep it small. If it's more than about one day of work, split it into several
  tickets and say in which order.

## 4. Hand off

Write the ticket with the Write tool to `.agent-tmp/ticket.md` first.

- New idea: `gh issue create --title "…" --label type:<feature|bug|chore> --label status:needs-approval --body-file .agent-tmp/ticket.md`.
- Existing issue: replace its body with the ticket (`gh issue edit <n> --body-file .agent-tmp/ticket.md`),
  add the `type:*` label, and move `status:idea` → `status:needs-approval`.
- Comment with the protocol format, then move the label. `Do next:` approve with
  `status:approved`, or comment what to change.
- **Locally**, ask for the approval right away with AskUserQuestion ("Approve
  (Recommended)" first). On approval, comment that they approved
  (`Next: status:approved`) and move the label to `status:approved`. That starts the
  tester on GitHub; if the human wants to go on locally, add the `local` label first, in a
  command of its own, and point them to `/peppeli:run <n>`. As a subagent, leave the
  approval to the session that started you. If they ask for changes instead, first comment
  `### Human: changes asked` with what they want, then revise.
- **Trust marker.** If the human answered your earlier questions, put one hidden
  line in the protocol comment: `<!-- trust:plan asked=<n> accepted=<n> changed=<n> -->`.
  Count each answered question, not each comment. An answer of `a` (your
  recommendation) is accepted, anything else is changed; `all rec` accepts every
  one. `accepted + changed` must equal `asked`. Add no marker when you only asked
  questions or skipped step 2 (see the protocol).

## Revising (`status:needs-approval`)

The human commented on your scenarios. Read the comments after your last one.

Every case ends in a comment in the protocol's format, with `Do next:` and `Next:`.

- **They approve without asking for a change** ("ok", "approved", "lgtm"): comment that
  they approved, then move `status:needs-approval` → `status:approved`.
- **They ask for changes**: change the scenarios, replace the issue body, and
  comment with one bullet per changed scenario. The status stays `status:needs-approval`.
- **They ask a question** and no change: answer it in the protocol's format, and end the
  comment with the hidden line `<!-- verdict:question -->`, so it isn't counted as asking
  for changes. The status stays.
- **An agent sent it back** (`Changes REQ-…` in the last agent comment): put the
  proposed scenario in the ticket, or a better one, and ask for approval as above.
