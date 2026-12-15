#!/usr/bin/env bash
# Checks scripts/reconcile-gate.mjs against a stubbed `gh` (erikhayry/tusch#601).
# Each case writes the GitHub responses the gate reads, then expects its exit code
# (0 runs reconcile, 1 skips it) and the start of its reason.
#
# Run: bash scripts/check-reconcile-gate.sh
set -uo pipefail

root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
failed=0

mkdir "$work/bin"
printf '#!/usr/bin/env bash\nexec node "%s" "$@"\n' "$root/scripts/fixtures/reconcile/gh" > "$work/bin/gh"
chmod +x "$work/bin/gh"

# reset: PR 7 from issue 3, with no comments anywhere, no ledger, default config.
reset() {
	rm -rf "$work/api" && mkdir "$work/api"
	echo '{"head":{"ref":"issue-3-thing"}}' > "$work/api/repos_o_r_pulls_7.json"
	for f in issues_7_comments pulls_7_comments pulls_7_reviews issues_3_comments; do
		echo '[]' > "$work/api/repos_o_r_${f}.json"
	done
	echo '{}' > "$work/config.json"
	unset STUB_FAIL
}
respond() { echo "$2" > "$work/api/repos_o_r_$1.json"; } # respond <file> <json>

# expect <name> <exit code> <stdout prefix>
expect() {
	local out code
	out=$(cd "$work" && PATH="$work/bin:$PATH" GH_REPO=o/r STUB_DIR="$work/api" \
		PEPPELI_CONFIG="$work/config.json" node "$root/scripts/reconcile-gate.mjs" 7 2>&1)
	code=$?
	[[ $code -eq $2 ]] || { echo "FAIL $1: exit $code, want $2 ($out)"; failed=1; }
	[[ $out == "$3"* ]] || { echo "FAIL $1: '$out' doesn't start with '$3'"; failed=1; }
}

bot='{"user":{"type":"Bot"},"body":"Approved"}'
person='{"user":{"type":"User"},"body":"Please rename this"}'

reset
expect 'nothing to reconcile is skipped' 1 'Reconcile #7 skipped'

reset
respond issues_7_comments "[$bot]"
respond pulls_7_reviews "[$bot, {\"user\":{\"type\":\"User\"},\"body\":\"\"}]"
expect 'bot comments and a bare human approval are skipped' 1 'Reconcile #7 skipped'

reset
respond contents_docs_requirements.md '{"name":"requirements.md"}'
expect 'a ledger on the default branch runs it' 0 'Reconcile #7: the project has a Markdown ledger'

reset
respond contents_docs_requirements.md '{"name":"requirements.md"}'
echo '{"requirements":false}' > "$work/config.json"
expect 'requirements off ignores the ledger' 1 'Reconcile #7 skipped'

reset
respond issues_7_comments "[$bot, $person]"
expect 'a human PR comment runs it' 0 'Reconcile #7: a human commented'

reset
respond pulls_7_comments "[$person]"
expect 'a human inline comment runs it' 0 'Reconcile #7: a human commented'

reset
respond pulls_7_reviews "[$person]"
expect 'a human review with a body runs it' 0 'Reconcile #7: a human commented'

reset
respond issues_3_comments '[{"user":{"type":"Bot"},"body":"### Triage\n- Rename: **Missed by review: yes**"}]'
expect 'a review miss on the issue runs it' 0 'Reconcile #7: triage marked a change on #3'

reset
respond issues_3_comments '[{"user":{"type":"Bot"},"body":"**Missed by review: no**"}]'
expect '"Missed by review: no" is skipped' 1 'Reconcile #7 skipped'

reset
export STUB_FAIL=1
expect 'GitHub unreachable runs it' 0 "Reconcile #7: GitHub couldn't be read"
unset STUB_FAIL

[[ $failed -eq 0 ]] && echo 'reconcile gate ok'
exit $failed
