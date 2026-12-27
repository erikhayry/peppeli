#!/usr/bin/env bash
# Runs check-agent-commits.mjs against a temporary git repository: an agent may
# commit app code, a human may commit anything, and an agent commit that touches
# .claude/, .github/ or peppeli.config.json fails. So does one that changes a file its
# role may not.
set -uo pipefail

root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
failed=0

export GIT_CONFIG_GLOBAL=$work/gitconfig GIT_CONFIG_NOSYSTEM=1
git config --global init.defaultBranch main
git init --quiet "$work/repo"
cd "$work/repo" || exit 1

# commit <author> <path> [role]
commit() {
	mkdir -p "$(dirname "$2")"
	echo "$RANDOM" >> "$2"
	git add -A
	git -c user.name="$1" -c user.email=x@example.invalid commit --quiet -m "$1 changes $2" \
		${3:+-m "Refs #5
Role: $3
Co-Authored-By: Someone <x@example.invalid>"}
}

# role_case <name> <pass|fail> <role> <path> [text]: one commit by a local agent, which
# commits as the human.
role_case() {
	git tag -f before > /dev/null
	commit human "$4" "$3"
	expect "$1" "$2" before..HEAD "${5:-}"
}

# expect <name> <pass|fail> <range> [text the output must hold]
expect() {
	local out code
	out=$(node "$root/scripts/check-agent-commits.mjs" "$3" 2>&1)
	code=$?
	if [[ $2 == pass && $code -ne 0 ]] || [[ $2 == fail && $code -eq 0 ]]; then
		echo "FAIL $1: expected $2, got exit $code: $out"
		failed=1
	elif [[ -n ${4:-} && $out != *"$4"* ]]; then
		echo "FAIL $1: no '$4' in: $out"
		failed=1
	fi
}

export PEPPELI_CONFIG=$work/config.json
echo '{}' > "$PEPPELI_CONFIG"
commit human README.md
git tag base
commit 'claude[bot]' src/a.ts
commit human .claude/skills/develop/SKILL.md
commit human .github/workflows/ci.yml
expect agent-app-code-and-human-pipeline pass base..HEAD
git tag ok
commit 'claude[bot]' .claude/skills/develop/SKILL.md
expect agent-skill fail ok..HEAD
git tag skill
commit 'claude[bot]' .github/workflows/agents.yml
expect agent-workflow fail skill..HEAD
git tag workflow
commit 'claude[bot]' peppeli.config.json
expect agent-config fail workflow..HEAD
expect unreadable-range pass nonsense..HEAD
# A branch cut before the base's agent commits is not blamed for them.
expect base-only-commits pass HEAD...ok

# Each role keeps to its files, wherever it ran.
role_case tester-feature pass 'test' src/lib/comic.feature
role_case tester-test pass 'test' src/lib/comic.e2e.ts
role_case tester-steps pass 'test' src/steps/comic.ts
role_case tester-ledger pass 'test' docs/requirements.md
role_case tester-code fail 'test' src/lib/comic.ts 'test may change only test and feature files: src/lib/comic.ts'
role_case developer-code pass develop src/lib/comic.ts
role_case developer-test pass develop src/lib/comic.e2e.ts
role_case developer-feature fail develop src/lib/comic.feature 'develop may change no feature files: src/lib/comic.feature'
role_case reviewer-anything fail reviewer src/lib/comic.ts 'reviewer may change nothing: src/lib/comic.ts'
role_case tech-lead-wording pass tech-lead src/lib/comic.feature
role_case local-agent-config fail develop peppeli.config.json 'a human applies those changes'
role_case unknown-role fail deploy src/a.ts 'unknown role "deploy"'

# Renaming a feature file away is a change to it.
git tag -f before > /dev/null
git mv src/lib/comic.feature src/lib/moved.txt
git -c user.name=human -c user.email=x@example.invalid commit --quiet -m 'Move' -m 'Role: develop'
expect developer-renames-feature fail before..HEAD 'src/lib/comic.feature'

# A merge brings in what others wrote.
git switch --quiet -c side
commit human src/side.feature
git switch --quiet main
commit human src/main.ts
git tag -f before > /dev/null
git -c user.name=human -c user.email=x@example.invalid merge --quiet --no-ff side -m 'Merge side' -m 'Role: develop'
expect developer-merge pass before..HEAD

# claude[bot] without a role: fine until gates are on.
git tag -f before > /dev/null
commit 'claude[bot]' src/b.ts
expect no-role-gates-off pass before..HEAD
echo '{ "gates": true }' > "$PEPPELI_CONFIG"
expect no-role-gates-on fail before..HEAD 'needs a "Role: <skill>" line'
git tag -f before > /dev/null
commit human src/b.ts
expect human-gates-on pass before..HEAD

if [[ $failed -eq 0 ]]; then
	echo "agent commits ok"
fi
exit $failed
