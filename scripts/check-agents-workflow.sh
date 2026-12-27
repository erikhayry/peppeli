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
for id in route issue-check waits handoff models append-costs append-trust; do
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
expect 'a comment that says too little' 0 '' handoff
[[ $(labels) == status:blocked ]] || fail 'a comment that says too little' "labels $(labels)"
[[ $(newest) == *"doesn't say what to do next"* && $(newest) == *'it was `status:needs-dev`'* ]] || fail 'a comment that says too little' "$(newest)"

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

# --- the model: the config's, or the issue's trial (REQ-21-5) ---
echo '{ "modelTrial": { "roles": ["develop"], "models": ["sonnet"] } }' > "$PEPPELI_CONFIG"
issue "$good" status:needs-dev
routes 'a trial' develop status:needs-dev
grep -qx 'model=sonnet' "$work/output" && grep -qx 'trial=sonnet' "$work/output" || fail 'a trial' "$(cat "$work/output")"
issue "$good" status:needs-review
routes 'a role that is not tried' reviewer status:needs-review
! grep -q '^trial=' "$work/output" || fail 'a role that is not tried' 'marked as a trial'

# A skill's own model would win over --model, so the job's copy has none.
mkdir -p "$work/copy/plugin"
cp -R "$root/plugin/skills" "$work/copy/plugin/skills"
expect 'no skill sets its model' 0 '' run models PEPPELI="$work/copy"
for skill in plan test develop reviewer triage tech-lead run; do
	diff "$root/plugin/skills/$skill/SKILL.md" "$work/copy/plugin/skills/$skill/SKILL.md" > "$work/diff"
	left=$(grep '^[<>]' "$work/diff" | grep -vE '^< model: [a-z]+$')
	[[ -z $left ]] || fail 'no skill sets its model' "$skill also changed: $left"
	! grep -q '^model:' "$work/copy/plugin/skills/$skill/SKILL.md" || fail 'no skill sets its model' "$skill still does"
done

# --- the ledger ---
git init -q --bare "$work/origin.git"
git init -q "$work/ws/main"
(cd "$work/ws/main" && git remote add origin "$work/origin.git" && git commit -q --allow-empty -m start && git push -q origin main)
ln -s "$root/scripts/costs.mjs" "$root/scripts/trust.mjs" "$work/ws/peppeli/scripts/"
ln -s "$root/lib" "$work/ws/peppeli/lib"
ledger() { git -C "$work/origin.git" show "bookkeeping:$1"; }
cat > "$work/execution.json" <<'JSON'
[{ "type": "system", "subtype": "init", "model": "claude-sonnet-5-6" },
 { "type": "result", "num_turns": 3, "duration_ms": 60000, "total_cost_usd": 0.5, "usage": { "output_tokens": 9 },
   "modelUsage": { "claude-haiku-5-5": {}, "claude-sonnet-5-6": {} } }]
JSON
row=$(ISSUE=5 SKILL=develop TARGET=5 CONCLUSION=success RUN_URL=https://example.invalid/1 TRIAL=sonnet node "$root/scripts/costs.mjs" row "$work/execution.json")
expect 'the first row' 0 '' run append-costs GITHUB_WORKSPACE="$work/ws" ROW="$row"
[[ $(ledger costs.csv | tail -n1) == *,develop,5,claude-sonnet-5-6+claude-haiku-5-5,3,*,github,sonnet ]] || fail 'the first row' "$(ledger costs.csv)"
# A file from before the new columns keeps its rows and gets the new header.
(cd "$work/ws/main" && git fetch -q origin bookkeeping && git switch -q --detach FETCH_HEAD &&
	printf 'date,issue\n2026-01-01,4\n' > costs.csv && git commit -qam old && git push -q origin HEAD:bookkeeping && git switch -q main && git branch -qD bookkeeping)
expect 'an older file' 0 '' run append-costs GITHUB_WORKSPACE="$work/ws" ROW="$row"
[[ $(ledger costs.csv) == "$(node "$root/scripts/costs.mjs" header)
2026-01-01,4
$row" ]] || fail 'an older file' "$(ledger costs.csv)"

issue "$good" status:reviewed
at 08:00 status:needs-approval
at 09:00 status:approved
merged owner false
expect 'a merged PR' 0 '' run append-trust GITHUB_WORKSPACE="$work/ws" SKILL= ISSUE= TRUST_PR=9 RUN_URL=
[[ $(ledger trust.csv | cut -d, -f2,3,14,15) == 'kind,issue,subject,verdict
pr,5,,
verdict,5,scenarios,approved
verdict,5,pr,approved' ]] || fail 'a merged PR' "$(ledger trust.csv)"

[[ $failed -eq 0 ]] && echo 'agents workflow ok'
exit "$failed"
