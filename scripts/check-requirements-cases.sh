#!/usr/bin/env bash
# Runs `peppeli check-requirements` against small repositories built here: feature
# files as the ledger, the Markdown ledger, and both during a migration.
set -uo pipefail

root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
failed=0
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

# repo <name>: a fresh repository with a config allowing legacy ids up to REQ-052.
repo() {
	dir=$work/$1
	mkdir -p "$dir/src"
	git init --quiet "$dir"
	echo '{ "requirements": { "lastLegacyId": 52 } }' > "$dir/peppeli.config.json"
}

# file <path> <content>: writes a file into the current case's repository.
file() {
	mkdir -p "$(dirname "$dir/$1")"
	printf '%s\n' "$2" > "$dir/$1"
}

# expect <name> <pass|fail> <text>: runs the check; the outcome must match and the
# output must contain <text>.
expect() {
	local name=$1 outcome=$2 text=$3 out status
	out=$(cd "$dir" && PEPPELI_CONFIG='' node "$root/bin/peppeli.mjs" check-requirements 2>&1)
	status=$?
	if [[ $outcome == pass && $status -ne 0 ]] || [[ $outcome == fail && $status -eq 0 ]]; then
		printf 'FAIL %s: expected %s, exit %s\n%s\n' "$name" "$outcome" "$status" "$(sed 's/^/  /' <<< "$out")"
		failed=1
	elif ! grep -qF -- "$text" <<< "$out"; then
		printf 'FAIL %s: output lacks "%s"\n%s\n' "$name" "$text" "$(sed 's/^/  /' <<< "$out")"
		failed=1
	fi
}

feature='Feature: Library

  @REQ-12-1
  Scenario: Delete a comic
    Given I have a comic "Moon"
    When I delete "Moon"
    Then "Moon" is not in my library

  # A comment between scenarios
  @REQ-12-2 @slow
  Scenario Outline: Open a comic
    Given I have a comic "<title>"
    Then I see "<title>"

    Examples:
      | title |
      | Moon  |'

repo empty
expect empty pass '0 requirements (0 scenarios)'

repo features
file src/library/test/library.feature "$feature"
file src/library/test/a11y.e2e.ts "test('library', { tag: '@REQ-12-1' }, async () => {});"
# Dependencies are not the project's requirements.
file src/node_modules/pkg/x.feature 'Feature: Theirs
  Scenario: untagged'
expect features pass '2 requirements (2 scenarios), 2 proven, 0 gaps'

repo untagged
file src/a.feature 'Feature: A
  Scenario: Nothing tagged
    Given nothing'
expect untagged fail 'src/a.feature:2: scenario "Nothing tagged" has no @REQ-… tag'

repo two-tags
file src/a.feature 'Feature: A
  @REQ-12-1 @REQ-12-2
  Scenario: Two
    Given nothing'
expect two-tags fail 'has 2 @REQ-… tags; one requirement per scenario'

repo on-feature
file src/a.feature '@REQ-12-1
Feature: A
  Scenario: One
    Given nothing'
expect on-feature fail '@REQ-12-1 on Feature; put each @REQ-… tag on its scenario'

repo on-examples
file src/a.feature 'Feature: A
  @REQ-12-1
  Scenario Outline: One
    Given "<x>"

    @REQ-12-2
    Examples:
      | x |
      | 1 |'
expect on-examples fail '@REQ-12-2 on Examples'

repo skipped
file src/a.feature '@skip
Feature: A
  @REQ-12-1
  Scenario: Later
    Given nothing'
expect skipped fail 'scenario "Later" is skipped'

repo malformed
file src/a.feature 'Feature: A
  @REQ-12-x
  Scenario: Bad
    Given nothing'
expect malformed fail 'malformed id "REQ-12-x"'

repo legacy-moved
file src/a.feature 'Feature: A
  @REQ-012
  Scenario: Moved from the ledger
    Given nothing'
expect legacy-moved pass '1 requirements (1 scenarios), 1 proven'

repo new-sequential
file src/a.feature 'Feature: A
  @REQ-053
  Scenario: New number
    Given nothing'
expect new-sequential fail 'REQ-053 takes a new sequential number'

ledger='# Requirements

### REQ-012 Old behaviour

- Status: active
- Statement: it works.
- Proven by: tagged tests

### REQ-013 Not built yet

- Status: active
- Proven by: gap (#40)'

repo migrating
file docs/requirements.md "$ledger"
file src/old.e2e.ts "test('old', { tag: '@REQ-012' }, async () => {});"
file src/library/test/library.feature "$feature"
expect migrating pass '4 requirements (2 scenarios, 2 in docs/requirements.md), 3 proven, 1 gaps'

repo duplicate
file docs/requirements.md "$ledger"
file src/old.e2e.ts "test('old', { tag: '@REQ-012' }, async () => {});"
file src/a.feature 'Feature: A
  @REQ-012
  Scenario: Moved but still in the ledger
    Given nothing'
expect duplicate fail 'src/a.feature:3: duplicate id REQ-012 (also at docs/requirements.md:3)'

repo untested-ledger
file docs/requirements.md "$ledger"
expect untested-ledger fail 'REQ-012: no test tags @REQ-012'

repo unknown-tag
file src/x.e2e.ts "test('x', { tag: '@REQ-99-1' }, async () => {});"
expect unknown-tag fail 'tags unknown requirement REQ-99-1'

if [[ $failed -eq 0 ]]; then
	echo "requirements ok"
fi
exit $failed
