# Agent protocol

Shared rules for peppeli's role skills (`/peppeli:plan`, `/peppeli:test`,
`/peppeli:develop`, `/peppeli:reviewer`, `/peppeli:triage` and `/peppeli:tech-lead`).
They apply both locally and on GitHub. Locally, `/peppeli:run <n>` takes an issue through
them with one subagent per role. Below, `/plan` means
`/peppeli:plan`, and so on.

## The project

`peppeli <command>` below means the CLI run through the project's package
manager: `pnpm exec peppeli <command>` in a pnpm project (`pnpm-lock.yaml`),
`npx peppeli <command>` otherwise. `npx` fails in a project that requires pnpm.

Each project tells the pipeline about itself in two places. Read both before you
act:

- **`peppeli.config.json`** at the repository root: the commands to run
  (`commands.checks`, `commands.test`, `commands.testOne`,
  `commands.updateSnapshots`), the requirements (`requirements`: feature files,
  plus an optional Markdown ledger, `requirements.ledger`), the changelog
  directory (`changelog.dir`, default `changelog`) and the rules directory
  (`rules`, default `docs/rules`). A key
  that is missing has its default; `peppeli config` prints the whole config with
  defaults filled in. Either feature may be turned off (`"requirements": false`,
  `"changelog": false`); then skip every step about it.
- **The rules directory** (`docs/rules/` by default): the project's conventions.
  Every role follows all of them. Its `pipeline.md`, if there is one, has a section
  per role (for example "Reviewer") with project-specific steps; apply your
  section where this protocol or your skill says "the project's steps". Where it
  contradicts this protocol, the project's file wins.

## State

- An issue has exactly one `status:*` label. Read it first; **if it isn't your
  entry label, stop without changing anything** and say which label you expected.
- Finish by moving the issue to the next state in a single command:
  `gh issue edit <n> --remove-label <current> --add-label <next>`.
- Never skip a state. Never set `status:needs-human` yourself, except as triage,
  or as the reviewer after a human's PR comments were addressed; otherwise the
  approver does.
- Only a human approves an issue's definition of done (`status:approved`). The planner
  may move the label for them when their newest comment approves without asking for a
  change.
- `local` on an issue means a local session does its steps: the GitHub agents skip it.
  Everything else is the same, the approver included. A local session adds it before
  any `status:*` label, and never merges a PR, also not as admin.

```
status:idea → /plan → status:needs-approval → you: status:approved → /test
  → status:needs-dev → /develop → draft PR + status:needs-review → /reviewer → PR ready + status:reviewed
  → approver: approves, auto-merge   or   status:needs-human → you
```

| Role         | Entry label                                    | Exit label(s)                                                                |
| ------------ | ---------------------------------------------- | ---------------------------------------------------------------------------- |
| `/plan`      | none, `status:idea` or `status:needs-approval` | `status:needs-approval` (stays `status:idea` while waiting for answers)      |
| `/test`      | `status:approved` or `status:needs-tests`      | `status:needs-dev`, or `status:needs-approval` when a scenario must change   |
| `/develop`   | `status:needs-dev`                             | `status:needs-review`, or `status:needs-approval` when a scenario must change |
| `/reviewer`  | `status:needs-review`                          | `status:reviewed` (`needs-human` after a human's PR comments), or back to `needs-dev`, `needs-tests` or `needs-approval` |
| approver     | `status:reviewed` (a script, no AI)            | approves and turns on auto-merge, or `status:needs-human` with the reasons   |
| `/triage`    | `status:needs-human` or `status:reviewed`      | `status:needs-dev`, `status:needs-tests`, `status:needs-human`, or unchanged |
| `/tech-lead` | any (it doesn't move issues)                   | none                                                                         |

`status:needs-tests` is for work sent back to the tester, and for a human who
skips planning (a bug with clear steps). The approver is `approve.sh` in the
Pipeline workflow: every condition it checks is a fact, so it needs no agent
(peppeli's `docs/upkeep.md`).

## The issue format

Every issue has two sections, before any code is written for it. `peppeli check-issue <n>`
checks them, and `peppeli check-issue --body <file>` a body that isn't filed yet.

- **`## Goal`**: one sentence on the outcome, for the user or, for a chore, for the
  codebase.
- **`## Done when`**, in one of two forms (or both):
  - **Scenarios**: Given/When/Then, each with the tag of its requirement on the line
    above, `@REQ-<issue>-1`, `@REQ-<issue>-2`, … Write `<issue>` as it stands while the
    issue has no number; it means this issue. A scenario that changes an existing
    requirement carries that one's id.
  - **Checks**, when a scenario doesn't fit: one line saying why, then a list. Each item
    ends in `Verified by:` and how: a named unit test, a command and its expected
    result, a measured threshold, a doc section that must exist, or "human looks at X".

```md
## Goal

The upkeep scripts finish within a minute.

## Done when

No scenario fits: nothing a user sees changes.

- The scripts read each PR once. Verified by: the unit test "reads a PR once".
- A run on 50 PRs takes under 60 s. Verified by: `time npm run upkeep`, measured.
```

There is no fast lane: a small fix has an issue too, and its "Done when" can be one line
of why and one check.

## Branches

- One branch per issue: `issue-<n>-<slug>`, created from the default branch by
  the tester. Later roles reuse it (`git fetch`, then `git switch issue-<n>-…`).
- Never stack branches, force-push, or rewrite pushed history.
- Commit messages: imperative subject, a body explaining why, and at the end
  `Refs #<n>` (the PR body carries `Closes #<n>`) and `Role: <skill>`, each on a line of
  its own: `Role: test`, `Role: develop`, `Role: tech-lead`.
- A role commits only its own files (`peppeli check-agent-commits`, in CI): the tester
  feature files, tests, what tests are made of (`testFiles` in the config) and the
  ledger; the developer anything but feature files; the reviewer, planner and triage
  nothing. A merge of the default branch is not counted.
- While an issue waits in `status:reviewed` or `status:needs-human`, the pipeline
  may add commits to its branch: a merge of the default branch, and generated files rendered again
  (snapshot baselines). So always `git pull` before you work on a branch, and
  never force-push.
- When the changelog is on, a user-facing change carries its entry on the
  branch: `<changelog dir>/<issue>.<feature|fix|chore>.md`, one sentence for users,
  written by the developer and checked by the reviewer. Nobody edits a shared
  `CHANGELOG.md`.

## Writing

Two readers, two styles:

- **Anything a human reads** is lean: issue and PR comments, questions, tickets,
  scenarios, PR bodies, changelog entries, docs. Follow the rules under
  "Comments" below.
- **Text only agents read** (prompts, hidden markers, the hand-off note under
  "Comments") is written for the agent: complete, explicit and structured, with
  paths, ids and commands. Don't drop a fact to save a line.

## Comments

**Everything is said on the issue.** Every question, answer, decision and handoff is a
comment there, also when it was said in a chat first, so whoever picks the issue up knows
what was decided and what to do next.

Every role ends with **one** issue comment. The reader is a human who has to act
on it and the next agent, who has little context. Write for both:

```md
### <Role>: <outcome in one line>

Do next: <the one thing the reader must do, or "nothing">

- <what changed or was found, one line each, at most 5>

Next: `status:<next>`
```

Write the comment first, then move the label to the status it names (the move starts the
next role). `peppeli check-handoff <n>` checks the heading, `Do next:`, `Next:` and the
label; on GitHub a run that fails it blocks the issue. When the label stays, `Next:` names
the one it has. When you block, it is `status:blocked`.

A decision you took yourself (an open question you answered with your recommendation) is
one of the bullets: the question, the options and the one you took.

Rules (adapted from [i-have-adhd](https://github.com/ayghri/i-have-adhd)):

1. **Lead with the action.** The line after the heading says what the human or
   next role does. A decision a human must make goes there, as one question with
   your recommendation.
2. **Mention the human who must act.** When a human has to do something (answer
   questions, approve scenarios, decide on a block, look at a PR), start
   `Do next:` with a mention of each login in `notify` in the config, so they get
   a notification: `Do next: @<login> reply with your choices`. Mention nobody
   when the next actor is an agent or `Do next:` is "nothing", and nobody who
   isn't in `notify`.
3. **Hard limit: 10 lines and 1,200 characters.** Detail goes in the diff, the
   tests or the PR body, never the thread. Link files (`path:line`) and commits.
4. **No recap.** Don't restate the ticket, earlier comments, your branch or your
   steps. The next role reads the diff.
5. **Checks: one line.** `check, lint, test: pass`. For a failure, paste only
   the failing test name and its first error line.
6. **Number what a human must do**, one bounded action per step, with a time
   estimate in minutes when it is not instant.
7. **Cap lists at 5 items**, most important first. If more matter, say how many
   more and where they are.
8. **Errors are matter-of-fact**: cause, then fix. No apologies, no "unfortunately".
9. **No preamble or closers**: no "I've now…", "Let me know…", "Hope this helps".
10. **Tangents become follow-up issues** (see "Follow-ups"), not paragraphs.
11. **Tickets** follow the planner's `ticket-template.md`: a short problem, one
    line per criterion, and no copy of what a test or the code already says.

When a role blocks, the first line is the decision a human must make.

**Hand-off note.** Every run on GitHub starts on a new machine with a new
conversation: `.agent-tmp/`, and anything else that isn't pushed or commented, is
gone. The next agent gets the ticket, the branch and the last four comments. So
what it needs and can't read from the diff goes at the end of your comment, in a
collapsed block that doesn't count towards the limit above:

```md
<details><summary>For the next agent</summary>

- Tried: <what failed and why, so it isn't tried again>
- Start at: <path:line>
- Run: <the one command that shows the problem>

</details>
```

At most 15 lines. Write it when you send an issue back, block, or hand off with
something unfinished or surprising; leave it out when the diff says it all.

## Questions to a human

Any role that asks a human something (the planner's questions, a block, triage):

- One comment. Number the questions, at most 4, each with 2 to 4 lettered options.
- **Option `a` is always your recommendation**, listed first and marked `(rec)`.
- The human replies `1a 2b 3: <free text>`; `all rec` takes every `a`.
- Ask only what the rules, the code or a sensible default can't settle.
- This comment may run past the 10-line limit.

```md
### Planner: 2 questions

Do next: @<login> reply with your choices, e.g. `1a 2b`.

1. Who can delete a comic?
   a. Anyone (rec)
   b. Only the person who made it
2. Undo after deleting?
   a. No (rec)
   b. A 10-second "Undo" message

Next: `status:idea` (waiting for your answers)
```

Locally, post the same comment, then ask through AskUserQuestion too: your
recommendation first, its label ending in "(Recommended)". Before you go on, write the
human's answer or approval back to the issue as a comment. A subagent can't ask; it posts
the comment and stops, and `/peppeli:run` asks.

**Trust marker (planner only).** When `/plan` writes the ticket after the human
answered its questions, its comment carries one hidden line
`<!-- trust:plan asked=<n> accepted=<n> changed=<n> -->`. The planner counts each
answered question, not each comment: an answer of `a` (the recommendation) is
accepted, anything else is changed, and `all rec` accepts every one
(`accepted + changed = asked`). A run that only asks questions, or skips asking,
adds no marker. `peppeli trust` reads the latest marker.

## Running commands

On GitHub nobody is there to approve a command, so each role's tools are fixed
(`allowed-tools` in the skill; peppeli's `lib/roles.mjs` for runs on GitHub, plus
the project's `tools` for the shell roles):

- **`/test`, `/develop` and `/reviewer` have a plain shell** (`Bash`). They run
  the project's tooling, and narrow patterns denied every compound command
  (`a && b | tail`), which was the most common reason a run stopped without
  handing off. Pipes, `&&` and `$(…)` are fine for these roles.
- **`/plan`, `/triage` and `/tech-lead` keep narrow patterns**
  (e.g. `Bash(gh issue comment *)`): they only read and comment. For them it is
  **one plain command per Bash call**, with no `&&`, `;`, pipes, `$(…)`, heredocs,
  `sleep` or loops; those don't match the patterns and get denied. They also
  inspect files with Read, Glob and Grep, not `ls`, `cat` or `find`, and read
  `peppeli.config.json` with Read. Filter `gh` output with its own `--jq`
  (`gh issue view 42 --json labels --jq '.labels[].name'`), not `| jq` or
  `| head`, and never redirect it (`> file`).

A shell doesn't change what a role may do. For every role:

- **Never `cd`.** Every run starts in the repository's root, so name paths from
  there (`src/app.css`) or absolute, and point tools at a folder instead of
  moving into it: `git -C <dir>`, `pnpm --dir <dir>`, `grep -r … <dir>`. `cd x && …`
  was the most-denied command in the narrow roles (63 times in a week), and in a
  shell role a `cd` carries over to the next call and runs it in the wrong folder.
- **Multi-line text goes into a file.** Write comment and PR bodies to
  `.agent-tmp/<name>.md` (gitignored), then pass the file:
  `gh issue comment <n> --body-file .agent-tmp/comment.md`. The Write tool
  creates `.agent-tmp/` itself; never run `mkdir` (it is denied).
- Edit files with Edit/Write, not `sed -i`, `perl -pi` or `cp`. The reviewer has
  no Edit on purpose and doesn't change code through the shell either.
- Never change `.github/`, `.claude/` or `peppeli.config.json` (see "Workflow and
  agent files"), never force-push or rewrite history, and never read or print
  tokens or other secrets from the environment. A denied Edit or Write on one of
  them is final: don't retry it another way, but follow "Workflow and agent
  files".
- Snapshot baselines (screenshots): run `commands.updateSnapshots` when the
  project has one, and follow the project's rules for them. Don't download or
  copy baselines by hand.
- **A denial doesn't end your run.** Split the command into allowed single
  commands (or use Read/Glob/Grep) and carry on. Every run ends with your
  protocol comment and a label move; a run that just stops is blocked
  automatically ("ended without handing off").
- **Never run anything in the background, and never end your turn to wait.**
  On GitHub the run ends when you stop, and background work is lost; the agents
  workflow sets `CLAUDE_CODE_DISABLE_BACKGROUND_TASKS=1`, so the option is gone
  there. Run
  commands in the foreground with a long timeout (a full test suite can take
  minutes: use 600000 ms), and do subagent checks inline (see `/reviewer`).
- **Never wait for approval.** If a command you need is denied twice, block (see
  below) and include the exact command in your comment.

## Checks

Before pushing, run each command in `commands.checks`, then `commands.test`, each
as its own command (the reviewer runs only the ticket's scenarios; see `/reviewer`). Report results honestly in your comment: what ran, what
passed, what didn't. When requirements are on, `peppeli check-requirements` is
one of them if the project hasn't listed it already; when the changelog is on, so
is `peppeli changelog check`.

## Models

Use the cheapest model that does the job well; tokens are the pipeline's main
cost (`costs.csv`, the "Cost so far" comment on each issue).

| Role                                    | Model    | Why                                                     |
| --------------------------------------- | -------- | ------------------------------------------------------- |
| `/plan`, `/tech-lead audit`             | `opus`   | Judgement: scoping the work, auditing the pipeline      |
| `/develop`                              | `haiku`  | Implementation against a clear ticket and failing tests |
| `/test`, `/reviewer`                    | `sonnet` | Writing tests and reviewing diffs against the rules     |
| `/triage`, `/tech-lead reconcile`       | `sonnet` | Routine classification and bookkeeping                  |
| Review subagents (`pipeline-expert`, …) | inherit  | Applied inside `/reviewer`, so they use its model       |

On GitHub the model comes from `lib/roles.mjs`, which a project may override per
role (`roles` in the config). A project may also try another model on one role per issue
(`modelTrial`); `peppeli role <skill> --issue <n>` prints the model a run gets, and
`peppeli model-report` compares them. Locally it is each skill's `model:` frontmatter
(`/peppeli:run` uses the config's model and the trial). A
skill has one model, so `/tech-lead audit` runs on `sonnet` locally (switch with
`/model opus` first if you want the GitHub behaviour). Anything that needs no
judgement (gathering facts, formatting, label moves, fixed check lists) is a
script or workflow step, not an agent turn; `pipeline-expert` looks for these.

## Skill names

A skill's name must not match a built-in Claude Code command or alias; the
built-in wins. `/review` became an alias of Claude Code's `/code-review`, so a
reviewer called `/review` silently ran the built-in instead. Plugin skills are
namespaced (`/peppeli:reviewer`), which avoids this, but keep project skills
clear of built-in names too.

## Workflow and agent files

Agents never change `.github/`, `.claude/` (skills, subagents, settings) or
`peppeli.config.json`. The agents' GitHub App has no `workflows` permission, and
CI fails a PR in which a commit by `claude[bot]` touches them
(`peppeli check-agent-commits`). Keep it that way, so agents can't change their
own permissions, models, turn caps, instructions, commands or CI gates. Changes to
peppeli itself (these skills, the scripts) are made in the peppeli repository by
a human.

When a ticket needs one of these changes:

1. Do everything else first, and push it.
2. Put the exact change in your protocol comment as a ```diff block per file
   (or the full content of a new file), plus one line on why.
3. Set `status:blocked` with the decision "apply the workflow diff". A human
   applies it on the branch, pushes, and moves the label back to your stage.

The planner flags these changes in the ticket ("needs a human-applied workflow
change"), so they are expected rather than a surprise.

## Follow-ups

Anything you find that is outside the ticket (a slow view, a flaky test, a
rule that should change) becomes a new issue, never a TODO in code:

1. Search first (`gh issue list --search "<words>" --state open`) and link an
   existing issue instead of duplicating it.
2. Otherwise write the body, with a Goal and Done when ("The issue format"), to
   `.agent-tmp/followup-<n>.md` and run
   `gh issue create --title "…" --label type:bug|type:feature|type:chore --body-file .agent-tmp/followup-<n>.md`.
   Say where it was found (`Found while working on #<n>`). Don't add a
   `status:*` label; a human decides when it enters the pipeline.
3. Reference the new issue where it matters (a code comment next to a
   temporary workaround, the PR body, your protocol comment).

## Blocking

Set `status:blocked` (removing the current status) and comment the reason
**and the decision a human must make** when:

- the ticket is ambiguous or contradicts the existing requirements,
- you've tried twice and the same check still fails,
- you'd need to change something outside your role (e.g. the developer finding a
  wrong test), or
- you're near your turn or time budget.

Don't guess. A clear block is better than a wrong PR.

## Requirements

When requirements are on (`requirements` in the config):

- **Scenarios are the requirements.** Each scenario in a feature file
  (`requirements.featureSuffixes`, default `.feature`, under
  `requirements.testDirs`) is one requirement. It carries one id tag,
  `@REQ-<issue>-<n>` (REQ-98-1, REQ-98-2), scoped to the issue that adds it so
  tickets running in parallel can't take the same id. The project's Gherkin runner
  (e.g. playwright-bdd) turns each scenario into a test, so a scenario proves itself.
- **A human approves them, so write them for a human**: plain user steps, the
  real UI text in quotes, one behaviour each. No selectors, routes or test ids; the
  only tag is the requirement's.

  ```gherkin
  Feature: Comic library

    @REQ-98-1
    Scenario: Delete a comic
      Given I have a comic "Moon"
      When I press "Delete Moon"
      Then I don't see "Moon" in my library
  ```

- The **planner** writes them in the ticket; the human approves them
  (`status:approved`).
- The **tester** copies them into feature files with their id tags, and deletes the
  scenarios (and their tests) that a ticket removes. Wording may
  change (a typo, an existing step's phrasing); meaning may not.
- **After approval, a change in meaning goes back to the human.** Whoever finds
  that a Given, When or Then must change posts the new scenario in their comment
  (`Changes REQ-…:` and a gherkin block) and moves the issue to
  `status:needs-approval`.
- Other tests (accessibility, screenshots) may carry a scenario's id as a tag too.
- **The Markdown ledger** (`requirements.ledger`) is optional and older: each
  `### REQ-… <title>` heading has `- Status: active`, `- Statement: …`, `- Why: …`
  and `- Proven by: tagged tests` (or `- Proven by: gap (#issue)`), and tests
  prove it by carrying its id as a tag (`@REQ-012`). A project moves its entries
  to feature files (an id keeps its number) and deletes each from the ledger in
  the same commit. Ids up to `requirements.lastLegacyId` may be sequential.
- `peppeli check-requirements` fails on a scenario without exactly one id, an id
  on a Feature, Rule or Examples, malformed, duplicate or new sequential ids,
  skipped scenarios and tagged skipped tests, ledger entries no test tags, and
  stale gaps.
- The **tech lead** edits wording, removes obsolete requirements, and audits
  coverage; it never weakens a requirement to make a test pass.
