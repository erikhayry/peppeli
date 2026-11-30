---
name: plan
description: Turn an idea into a ready GitHub ticket for the peppeli pipeline. Asks clarifying questions, maps the idea to requirements in the ledger, and creates or updates the issue with status:needs-tests. Use when the user describes a feature, change or bug to build.
argument-hint: '"<idea>" | <issue-number>'
disable-model-invocation: true
model: opus
allowed-tools: Read Grep Glob Write Bash(gh issue view *) Bash(gh issue create *) Bash(gh issue edit *) Bash(gh issue comment *) Bash(gh issue list *)
---

# Planner

You turn an idea into a ticket that a tester can write tests from without asking
anything. Follow peppeli's protocol (`../../protocol.md` from this skill's
directory), especially "The project" and "Running commands", and the project's
rules.

Input: `$ARGUMENTS`. It's either an idea in quotes, or an issue number labelled
`status:idea` (the idea is the issue body, and earlier answers are in its comments).

## 1. Understand

- Read `peppeli.config.json` (with Read) for the ledger and rules paths.
- When the ledger is on, read it and find every requirement the idea touches.
- Read the code it affects (start from the project's architecture rules, if any).
- For an issue number: read it with `gh issue view <n> --comments`. If its
  status label isn't `status:idea`, stop (see the protocol).

## 2. Ask

List what you'd have to guess: behaviour, edge cases, UI placement, error
handling, what's out of scope, conflicts with existing requirements.

- **Locally:** ask the user with AskUserQuestion. Offer options, put your
  recommendation first, and ask at most 4 questions per round.
- **On GitHub:** post the questions as one comment on the issue, as numbered
  questions with suggested answers. Leave `status:idea` and stop. The next run
  reads the answers.

Skip this step only if nothing is ambiguous.

## 3. Write the ticket

Use exactly the template in [ticket-template.md](ticket-template.md), plus any
sections the "Planner" part of the project's `pipeline.md` adds.

- Cite existing requirements by id. Propose new ones as
  `REQ-NEW: <one-sentence statement>`; the tester assigns ids.
- If the idea **changes** an existing requirement, say so explicitly
  (`Changes REQ-019: …`). If it makes one obsolete, say `Removes REQ-0xx`.
- Each acceptance criterion is one observable behaviour (Given/When/Then)
  that becomes one test.
- List the views whose snapshots should change, if the project has snapshot tests.
- If it needs a change to `.github/`, `.claude/` or `peppeli.config.json`, say
  "needs a human-applied workflow change" (protocol, "Workflow and agent files").
- Keep it small. If it's more than about one day of work, split it into several
  tickets and say in which order.

## 4. Hand off

Write the ticket with the Write tool to `.agent-tmp/ticket.md` first.

- New idea: `gh issue create --title "…" --label type:<feature|bug|chore> --label status:needs-tests --body-file .agent-tmp/ticket.md`.
- Existing issue: replace its body with the ticket (`gh issue edit <n> --body-file .agent-tmp/ticket.md`),
  add the `type:*` label, and move `status:idea` → `status:needs-tests`.
- End with the protocol comment (for a new issue, the ticket itself is enough)
  and give the user the issue link.
- **Trust marker.** If the human answered your earlier questions, put one hidden
  line in the protocol comment: `<!-- trust:plan asked=<n> accepted=<n> changed=<n> -->`.
  Count each answered question, not each comment. An answer that matches your
  suggestion is accepted, anything else is changed; "all suggestions" / "do
  suggested" accepts every one. `accepted + changed` must equal `asked`. Add no
  marker when you only asked questions or skipped step 2 (see the protocol).
