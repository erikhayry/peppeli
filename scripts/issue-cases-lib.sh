#!/usr/bin/env bash
# Sourced by check-issue-cases.sh, check-hook.sh and check-agents-workflow.sh: a stubbed
# `gh` on PATH that serves issue 5, and functions that set the issue up. Sets $root and
# $work, and removes $work at the end.
root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
work=$(mktemp -d)
trap 'rm -rf "${work:?}"' EXIT
export failed=0
# In CI these describe the pull request being tested, not the cases.
unset GITHUB_HEAD_REF GITHUB_BASE_REF GITHUB_ACTIONS

mkdir "$work/bin" "$work/stub"
printf '#!/usr/bin/env bash\nexec node "%s" "$@"\n' "$root/scripts/fixtures/issue/gh" > "$work/bin/gh"
chmod +x "$work/bin/gh"
export PATH=$work/bin:$PATH STUB_DIR=$work/stub GH_REPO=o/r
export GIT_CONFIG_GLOBAL=$work/gitconfig GIT_CONFIG_NOSYSTEM=1
git config --global init.defaultBranch main
git config --global user.name human
git config --global user.email x@example.invalid

# A body that follows the format, with two scenarios.
export good='## Goal

A reader can delete a comic.

## Done when

```gherkin
Feature: Library

  @REQ-5-1
  Scenario: Delete a comic
    Given I have a comic "Moon"
    When I press "Delete Moon"
    Then it is gone

  @REQ-<issue>-2
  Scenario: Keep a comic
    Given I have a comic "Moon"
    When I press "Keep"
    Then I see "Moon"
```'

# issue <body> [label…]: issue 5, open, with no comments and no history.
issue() {
	local body=$1
	shift
	jq -n --arg body "$body" '{number: 5, state: "open", body: $body, labels: ($ARGS.positional | map({name: .}))}' \
		--args "$@" > "$STUB_DIR/issue.json"
	echo '[]' > "$STUB_DIR/comments.json"
	echo '[]' > "$STUB_DIR/timeline.json"
	: > "$STUB_DIR/log"
	for part in reviews comments conversation; do echo '[]' > "$STUB_DIR/pr-$part.json"; done
}

add() { # add <file> <json>
	jq --argjson item "$2" '. + [$item]' "$STUB_DIR/$1" > "$STUB_DIR/tmp" && mv "$STUB_DIR/tmp" "$STUB_DIR/$1"
}
at() { # at <HH:MM> <label>: a label was added
	add timeline.json "$(jq -n --arg t "2026-01-01T$1:00Z" --arg l "$2" '{event: "labeled", created_at: $t, label: {name: $l}}')"
}
comment() { # comment <HH:MM> <login> <body>
	add comments.json "$(jq -n --arg t "2026-01-01T$1:00Z" --arg u "$2" --arg b "$3" '{id: 1, created_at: $t, user: {login: $u}, body: $b}')"
}

say() { # say <HH:MM> <login> <body> [file]: a comment by a person or a bot, on the issue or on PR 9
	local type=User
	[[ $2 == *'[bot]' ]] && type=Bot
	add "${4:-comments.json}" "$(jq -n --arg t "2026-01-01T$1:00Z" --arg u "$2" --arg y "$type" --arg b "$3" '{id: 1, created_at: $t, user: {login: $u, type: $y}, body: $b}')"
}
review() { # review <HH:MM> <login> <state> <body>: a review of PR 9
	add pr-reviews.json "$(jq -n --arg t "2026-01-01T$1:00Z" --arg u "$2" --arg s "$3" --arg b "$4" '{id: 1, submitted_at: $t, state: $s, user: {login: $u, type: "User"}, body: $b}')"
}
merged() { # merged <login> <is bot>: who merged PR 9
	jq -n --arg u "$1" --argjson b "$2" '{headRefName: "issue-5-delete", mergedAt: "2026-01-01T18:00:00Z", mergedBy: {login: $u, is_bot: $b}}' > "$STUB_DIR/pr.json"
}

fail() {
	echo "FAIL $1: $2"
	failed=1
}

# expect <name> <exit code> <text the output must hold, or ''> <command…>; sets $out
expect() {
	local name=$1 want=$2 text=$3 code=0
	shift 3
	out=$("$@" 2>&1) || code=$?
	[[ $code -eq $want ]] || fail "$name" "exit $code, want $want: $out"
	[[ -z $text || $out == *"$text"* ]] || fail "$name" "no '$text' in: $out"
}
