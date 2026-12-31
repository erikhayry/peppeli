#!/usr/bin/env bash
# Runs check-issue.mjs, check-handoff.mjs and issue-gate.mjs against a stubbed `gh` and a
# temporary repository (erikhayry/peppeli#19). Each scenario of the issue is a case.
# shellcheck disable=SC2154 # issue-cases-lib.sh sets root, work, good, out and failed
set -uo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/issue-cases-lib.sh"

export PEPPELI_CONFIG=$work/config.json
echo '{ "gates": true }' > "$PEPPELI_CONFIG"
peppeli() { node "$root/bin/peppeli.mjs" "$@"; }
check() { peppeli check-issue "$@"; }

checks='## Goal

The scripts are fast.

## Done when

No scenario fits: nothing a user sees changes.

- The scripts read each PR once. Verified by: the unit test "reads once".
- A run on 50 PRs takes under 60 s,
  also on a laptop. Verified by: `time npm run upkeep`.'

# --- check-issue <n> ---
issue "$good"
expect 'goal and scenarios' 0 'issue ok' check 5
issue "$checks"
expect 'goal and checks' 0 'issue ok' check 5
issue "${good/\#\# Goal/## Why}"
expect 'no goal' 1 'The issue has no goal' check 5
issue "${good/A reader can delete a comic./<!-- one sentence -->}"
expect 'an empty goal' 1 'The issue has no goal' check 5
issue "${good/\#\# Done when/## Scenarios}"
expect 'no done when' 1 'The issue has no definition of done' check 5
issue '## Goal

Faster.

## Done when

When it feels right.'
expect 'done when without scenarios or checks' 1 'The issue has no definition of done' check 5
issue "${checks/No scenario fits: nothing a user sees changes./}"
expect 'no reason' 1 "Say why a scenario doesn't fit" check 5
issue "${checks/ Verified by: \`time npm run upkeep\`./}"
expect 'a check with no way to verify it' 1 "Check 2 doesn't say how it is verified" check 5
[[ $out != *'Check 1'* ]] || fail 'a check with no way to verify it' "blames check 1: $out"
issue "${good/    Then it is gone/}"
expect 'a scenario without Then' 1 'Scenario "Delete a comic" needs Given, When and Then' check 5
# GitHub's issue form writes ### headings, and the human no code fence.
issue '### Goal

A reader can delete a comic.

### Done when

@REQ-<issue>-1
Scenario: Delete a comic
  Given I have a comic
  When I press "Delete"
  Then it is gone

### Checks

The colour is no behaviour.

- It is red. Verified by: human looks at the button.

### Notes

_No response_'
expect 'an issue form' 0 'issue ok' check 5
STUB_FAIL=1 expect 'GitHub unreachable' 2 "couldn't be read" check 5
expect 'no arguments' 2 usage check

# --- check-issue --body ---
printf '%s' "${good/\#\# Done when/## Later}" > "$work/body.md"
expect 'a body before the issue exists' 1 'The issue has no definition of done' check --body "$work/body.md"
printf '%s' "$good" > "$work/body.md"
expect 'a good body' 0 'issue ok' check --body "$work/body.md"

# --- check-issue --pr ---
git init --quiet "$work/repo"
cd "$work/repo" || exit 1
mkdir src docs
tag() { # tag <file> <text>: commits a file that holds the text
	echo "$2" > "$1"
	git add -A
	git commit --quiet -m "$1"
}
tag README.md x
git switch --quiet -c issue-5-delete
tag src/a.feature '@REQ-5-1'
tag docs/notes.md '@REQ-5-2 is only written about here'
issue "$good" status:needs-review
at 08:00 status:needs-approval
expect 'a PR whose issue was not approved' 1 'Issue 5 was not approved' check --pr
at 09:00 status:approved
at 10:00 status:needs-dev
expect 'a PR that leaves out a scenario' 1 'REQ-5-2 has no test' check --pr
[[ $out != *REQ-5-1* && $out != *approved* ]] || fail 'a PR that leaves out a scenario' "says more: $out"
tag src/b.e2e.ts "test('keep', { tag: '@REQ-5-2' })"
expect 'a PR with every scenario' 0 'issue ok' check --pr
# Scenarios without ids get theirs in ticket order, as the tester numbers them.
issue "$(grep -v '@REQ' <<< "$good")"
at 09:00 status:approved
expect 'scenarios without ids' 0 'issue ok' check --pr
git switch --quiet --detach
GITHUB_HEAD_REF=issue-5-delete expect "CI's detached checkout" 0 'issue ok' check --pr
GITHUB_HEAD_REF=ledger-7 expect 'a branch without an issue' 0 'names no issue' check --pr

# --- check-handoff ---
handoff='### Tester: two failing tests

Do next: nothing

- REQ-5-1 fails: no button

Next: `status:needs-dev`'
next_line=$'\nNext: `status:needs-dev`'
# after_tester <comment time> <comment> [label] [login]: the tester commented, and moved
# approved → label at 10:00
after_tester() {
	issue "$good" "${3:-status:needs-dev}"
	at 08:00 status:approved
	comment "$1" "${4:-human}" "$2"
	at 10:00 "${3:-status:needs-dev}"
}
after_tester 09:59 "$handoff"
expect 'a hand-off with its comment' 0 'hand-off ok' peppeli check-handoff 5
after_tester 07:00 "$handoff"
expect 'a move with no comment' 1 'The label moved with no comment' peppeli check-handoff 5
after_tester 09:59 "${handoff/Do next: nothing/}"
expect 'no Do next' 1 "The comment doesn't say what to do next" peppeli check-handoff 5
after_tester 09:59 "${handoff/Do next: nothing/Do next:}"
expect 'an empty Do next' 1 "The comment doesn't say what to do next" peppeli check-handoff 5
after_tester 09:59 "$handoff" status:needs-review
expect 'another status than the label' 1 'The comment and the label disagree' peppeli check-handoff 5
after_tester 09:59 "${handoff/"$next_line"/}"
expect 'no Next' 1 "doesn't name the next status" peppeli check-handoff 5
after_tester 09:59 'Done.' status:needs-dev 'claude[bot]'
expect 'no heading' 1 'has no "### <Role>:" heading' peppeli check-handoff 5
after_tester 09:59 "$handoff"
at 10:01 status:needs-review
expect 'a later role that said nothing' 1 'The label moved with no comment' peppeli check-handoff 5
# A script moved the issue on before the check ran.
issue "$good" status:needs-human
at 09:00 status:needs-review
comment 10:00 'claude[bot]' "${handoff/needs-dev/reviewed}"
at 10:01 status:reviewed
at 10:02 status:needs-human
expect 'the approver was faster' 0 'hand-off ok' peppeli check-handoff 5 --since 2026-01-01T09:30:00Z
# Comments by scripts and the human's answers are not the role's.
after_tester 07:00 "$handoff"
comment 09:58 'github-actions[bot]' "${handoff/Tester/Pipeline}"
comment 09:59 human "${handoff/Tester/Human}"
expect 'only others commented' 1 'The label moved with no comment' peppeli check-handoff 5
after_tester 09:59 "$handoff"
expect 'nothing since the run started' 1 'The label moved with no comment' peppeli check-handoff 5 --since 2026-01-01T10:30:00Z
# --complete writes the lines a role left out, when its comment and label are there.
completed() { MENTION=@owner peppeli check-handoff 5 --complete "$@"; }
after_tester 09:59 "$handoff"
expect 'nothing to complete' 0 'hand-off ok' completed
after_tester 09:59 'Done.' status:needs-dev 'claude[bot]'
expect 'completing for an agent' 3 'Next: `status:needs-dev`' completed
[[ $out == *'Do next: nothing; `/develop`'* && $out != *@owner* ]] || fail 'completing for an agent' "$out"
after_tester 09:59 'Done.' status:needs-approval 'claude[bot]'
expect 'completing for a human' 3 'Do next: @owner read the comment above' completed
after_tester 09:59 'Done.' status:blocked 'claude[bot]'
expect 'a block needs its own words' 1 "doesn't say what to do next" completed
after_tester 09:59 "$handoff" status:needs-review
expect 'a disagreement is not completed' 1 'The comment and the label disagree' completed
after_tester 07:00 "$handoff"
expect 'no comment is not completed' 1 'The label moved with no comment' completed
issue "$good" status:approved
at 08:00 status:approved
comment 09:59 'claude[bot]' 'Done.'
expect 'a label that stayed is not completed' 1 'has no "### <Role>:" heading' completed --since 2026-01-01T09:00:00Z
STUB_FAIL=1 expect 'hand-off, GitHub unreachable' 2 "couldn't be read" peppeli check-handoff 5

# --- issue-gate.mjs ---
gate() { node "$root/scripts/issue-gate.mjs" 5; }
count() { jq length "$STUB_DIR/comments.json"; }
unchanged() { [[ ! -s $STUB_DIR/log ]] || fail "$1" "changed something: $(cat "$STUB_DIR/log")"; }
issue 'It is broken' status:approved type:bug
expect 'a bare issue' 1 'The issue has no goal' gate
[[ $(jq -r '[.labels[].name] | join(",")' "$STUB_DIR/issue.json") == type:bug ]] || fail 'a bare issue' 'kept its status label'
expect 'a bare issue, edited' 1 'The issue has no goal' gate
[[ $(count) -eq 1 ]] || fail 'a bare issue, edited' "$(count) comments, want 1"
jq --arg b "$good" '.body = $b' "$STUB_DIR/issue.json" > "$work/fixed" && mv "$work/fixed" "$STUB_DIR/issue.json"
expect 'the issue is fixed' 0 'issue ok' gate
[[ $(count) -eq 1 && $(jq -r '.[0].body' "$STUB_DIR/comments.json") == *'has a goal and'* ]] || fail 'the issue is fixed' 'comment not updated'
issue "$good"
expect 'a good issue' 0 'issue ok' gate
unchanged 'a good issue'
issue 'An idea' status:idea
expect 'an idea is left alone' 0 'not checked' gate
unchanged 'an idea is left alone'
echo '{}' > "$PEPPELI_CONFIG"
issue 'It is broken' status:approved
expect 'gates off' 0 'Gates are off' gate
unchanged 'gates off'

[[ $failed -eq 0 ]] && echo 'issue checks ok'
exit "$failed"
