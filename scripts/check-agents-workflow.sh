#!/usr/bin/env bash
# Runs steps of .github/workflows/agents.yml as they are written there, with a stubbed
# `gh`: routing (the `local` label, the gate), the issue check and the hand-off check.
# shellcheck disable=SC2154 # issue-cases-lib.sh sets root, work, good, out and failed
set -uo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/issue-cases-lib.sh"

export PEPPELI_CONFIG=$work/config.json PEPPELI=$root PEPPELI_ROOT=$root RUNNER_TEMP=$work/tmp
echo '{ "gates": true }' > "$PEPPELI_CONFIG"
mkdir "$work/tmp" "$work/ws"
# The route step finds peppeli in ./peppeli. Its WIP limit has its own check
# (check-wip-script.sh), so here there is always room.
mkdir -p "$work/ws/peppeli/scripts"
ln -s "$root/bin" "$work/ws/peppeli/bin"
ln -s "$root/scripts/issue-gate.mjs" "$work/ws/peppeli/scripts/issue-gate.mjs"
printf '#!/usr/bin/env bash\nexit 1\n' > "$work/ws/peppeli/scripts/pipeline-wip.sh"
chmod +x "$work/ws/peppeli/scripts/pipeline-wip.sh"

# step <id>: the script of the step with that id.
step() {
	node -e '
		const [file, id] = process.argv.slice(1);
		const lines = require("fs").readFileSync(file, "utf8").split("\n");
		const start = lines.findIndex((line) => line.trim() === `id: ${id}`);
		const run = lines.findIndex((line, i) => i > start && /^ {8}run: /.test(line));
		if (start < 0 || run < 0) process.exit(1);
		const text = lines[run].slice(13);
		if (text !== "|") { console.log(text); process.exit(0); }
		let end = run + 1;
		while (end < lines.length && (lines[end] === "" || lines[end].startsWith(" ".repeat(10)))) end += 1;
		console.log(lines.slice(run + 1, end).map((line) => line.slice(10)).join("\n"));
	' "$root/.github/workflows/agents.yml" "$1"
}
for id in route issue-check waits handoff; do
	step "$id" > "$work/$id.sh"
	[[ -s $work/$id.sh ]] || fail "$id" 'step not found in agents.yml'
	if grep -qF '${{' "$work/$id.sh"; then fail "$id" "holds an expression this check can't fill in"; fi
done
# run <id> [VAR=value…]: runs the step; its outputs are in $work/output.
run() {
	local id=$1
	shift
	: > "$work/output"
	(cd "$work/ws" && env GITHUB_OUTPUT="$work/output" "$@" bash -eo pipefail "$work/$id.sh")
}
unchanged() { [[ ! -s $STUB_DIR/log ]] || fail "$1" "changed something: $(cat "$STUB_DIR/log")"; }

# --- route ---
route() { # route <label>: the label was added to issue 5
	run route EVENT=issues ACTION=labeled LABEL="$1" ISSUE=5 SENDER_TYPE=User IS_PR_COMMENT=false BODY= \
		REVIEW_STATE= PR=5 HEAD_REF= MERGED= DISPATCH_ISSUE= DISPATCH_AUDIT=
}
routes() { # routes <name> <skill or ''> <label>
	local skill
	expect "$1" 0 '' route "$3"
	skill=$(sed -n 's/^skill=//p' "$work/output")
	[[ $skill == "$2" ]] || fail "$1" "started '$skill', want '$2': $out"
}
issue "$good" status:approved
routes 'an approved issue' 'test' status:approved
issue "$good" status:needs-dev
routes 'an issue for the developer' develop status:needs-dev
for label in idea approved needs-tests needs-dev needs-review; do
	issue "$good" "status:$label" local
	routes "a local issue, $label" '' "status:$label"
done
issue 'It is broken' type:bug local
routes 'a local bug' '' type:bug
unchanged 'a local bug'
issue 'It is broken' status:approved
routes 'an approved issue without a goal' '' status:approved
grep -q 'remove-label status:approved' "$STUB_DIR/log" || fail 'an approved issue without a goal' 'kept its label'

# --- the issue check ---
issue 'It is broken' status:needs-tests
expect 'a bare issue is told, and the run is fine' 0 'The issue has no goal' run issue-check ISSUE=5
grep -q 'gh issue comment 5' "$STUB_DIR/log" || fail 'a bare issue is told, and the run is fine' 'no comment'
STUB_FAIL=1 expect 'a check that breaks fails the run' 1 "couldn't be read" run issue-check ISSUE=5

# --- blocked before it started ---
issue "$good" status:blocked
expect 'a blocked issue' 0 "isn't started" run waits ISSUE=5
grep -qx 'blocked=status:blocked' "$work/output" || fail 'a blocked issue' 'not reported'
issue "$good" status:needs-dev
expect 'a waiting issue' 0 '' run waits ISSUE=5
grep -qx 'blocked=' "$work/output" || fail 'a waiting issue' 'reported as blocked'

# --- the hand-off ---
echo '[]' > "$work/execution.json"
handoff() {
	run handoff ISSUE=5 SKILL='test' EXECUTION_FILE="$work/execution.json" RUN_URL=https://example.invalid/1 BRANCH=main \
		MENTION=@owner AGENT_STARTED=2026-01-01T09:00:00Z
}
labels() { jq -r '[.labels[].name] | join(",")' "$STUB_DIR/issue.json"; }
newest() { jq -r '.[-1].body' "$STUB_DIR/comments.json"; }
said='### Tester: two failing tests

Do next: nothing

Next: `status:needs-dev`'
issue "$good" status:needs-dev
at 08:00 status:approved
comment 09:10 'claude[bot]' "$said"
at 09:11 status:needs-dev
expect 'a good hand-off' 0 'hand-off ok' handoff
unchanged 'a good hand-off'

issue "$good" status:needs-dev
at 08:00 status:approved
comment 09:10 'claude[bot]' "${said/Do next: nothing/}"
at 09:11 status:needs-dev
expect 'a comment that leaves out a line' 0 '' handoff
[[ $(labels) == status:needs-dev ]] || fail 'a comment that leaves out a line' "labels $(labels)"
[[ $(newest) == '### Pipeline: completed the hand-off'* && $(newest) == *'/develop'* ]] || fail 'a comment that leaves out a line' "$(newest)"

issue "$good" status:needs-dev
at 08:00 status:approved
comment 09:10 'claude[bot]' "${said/needs-dev/needs-review}"
at 09:11 status:needs-dev
expect 'a comment that disagrees with the label' 0 '' handoff
[[ $(labels) == status:blocked ]] || fail 'a comment that disagrees with the label' "labels $(labels)"
[[ $(newest) == *'The comment and the label disagree'* && $(newest) == *'it was `status:needs-dev`'* ]] || fail 'a comment that disagrees with the label' "$(newest)"

issue "$good" status:needs-dev
at 08:00 status:approved
at 09:11 status:needs-dev
expect 'a move with no comment' 0 '' handoff
[[ $(labels) == status:blocked && $(newest) == *'The label moved with no comment'* ]] || fail 'a move with no comment' "$(labels): $(newest)"

issue "$good" status:approved
at 08:00 status:approved
expect 'a silent stop' 0 '' handoff
grep -q 'gh workflow run agents.yml' "$STUB_DIR/log" || fail 'a silent stop' 'not retried'
[[ $(labels) == status:approved ]] || fail 'a silent stop' "labels $(labels)"
expect 'a second silent stop' 0 '' handoff
[[ $(labels) == status:blocked ]] || fail 'a second silent stop' "labels $(labels)"

[[ $failed -eq 0 ]] && echo 'agents workflow ok'
exit "$failed"
