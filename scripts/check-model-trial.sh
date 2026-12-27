#!/usr/bin/env bash
# Checks the model trial: which role and model an issue tries (lib/roles.mjs), what is
# recorded of it (record-run.mjs, trust.mjs) and the report (model-report.mjs). The
# workflow's part, REQ-21-5, is in check-agents-workflow.sh.
# shellcheck disable=SC2154 # issue-cases-lib.sh sets root, work, good, out and failed
set -uo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/issue-cases-lib.sh"

peppeli() { node "$root/bin/peppeli.mjs" "$@"; }
git init -q --bare "$work/origin.git"
git init -q "$work/repo"
cd "$work/repo" || exit 1
git remote add origin "$work/origin.git"
unset PEPPELI_CONFIG
config() { echo "$1" > "$work/repo/peppeli.config.json"; }
model() { peppeli role "$@" | sed -n 's/^model=//p'; }

trial='"modelTrial": { "roles": ["plan", "test", "develop", "reviewer"], "models": ["opus", "sonnet", "haiku"] }'
config "{ $trial }"

# REQ-21-1, REQ-21-2
different=0
for skill in plan 'test' develop reviewer; do
	[[ $(model "$skill" --issue 42) == "$(model "$skill")" ]] || different=$((different + 1))
	[[ $(peppeli role "$skill" --issue 42) == "$(peppeli role "$skill" --issue 42)" ]] || fail 'REQ-21-2' "$skill changes"
done
[[ $different -eq 1 ]] || fail 'REQ-21-1' "$different roles on another model"

# REQ-21-3: also with a role's model overridden, and when issues have even numbers only.
spread() {
	node --input-type=module -e '
		import { trialOf } from "'"$root"'/lib/roles.mjs";
		import { loadConfig } from "'"$root"'/lib/config.mjs";
		const [first, step] = process.argv.slice(1).map(Number);
		const seen = new Set();
		for (let n = first; n <= 120; n += step) { const t = trialOf(loadConfig(), n); seen.add(`${t.role} ${t.model}`); }
		console.log([...seen].sort().join("\n"));' "$@"
}
usual='develop opus
develop sonnet
plan haiku
plan sonnet
reviewer haiku
reviewer opus
test haiku
test opus'
[[ $(spread 1 1) == "$usual" ]] || fail 'REQ-21-3' "$(spread 1 1)"
[[ $(spread 2 2) == "$usual" ]] || fail 'REQ-21-3, even numbers' "$(spread 2 2)"
config "{ $trial, \"roles\": { \"develop\": { \"model\": \"claude-opus-5-6\" } } }"
[[ $(spread 1 1) == "$(sed 's/develop opus/develop haiku/' <<< "$usual")" ]] || fail 'REQ-21-3, an override' "$(spread 1 1)"

# REQ-21-4
config '{}'
[[ $(peppeli role develop --issue 42) == "$(peppeli role develop)" ]] || fail 'REQ-21-4' 'the model changed'
expect 'an issue that is no number' 1 usage peppeli role develop --issue x

# REQ-21-6: a made-up transcript, in which a message with two blocks is there twice.
export CLAUDE_CONFIG_DIR=$work/claude
agents=$CLAUDE_CONFIG_DIR/projects/p/s/subagents
mkdir -p "$agents"
transcript() { # transcript <id> <agent> <HH:MM> <prompt> <cwd>
	echo "{\"agentType\":\"peppeli:$2\"}" > "$agents/agent-$1.meta.json"
	node -e '
		const [time, text, cwd] = process.argv.slice(1);
		const line = (s, more) => console.log(JSON.stringify({ timestamp: `2026-01-01T${time}:${s}.000Z`, cwd, ...more }));
		const said = (id, output, read) => ({ type: "assistant", message: { id, model: "claude-sonnet-5-6", usage: { input_tokens: 10, output_tokens: output, cache_read_input_tokens: read, cache_creation_input_tokens: 1000, cache_creation: { ephemeral_1h_input_tokens: 1000 } } } });
		line("00", { type: "user", message: { content: text } });
		line("05", said("a", 1, 0));
		line("06", said("a", 100, 0));
		line("30", said("b", 900, 100000));' "$3" "$4" "$5" > "$agents/agent-$1.jsonl"
}
transcript 1 tester 10:00 'Issue: 5
Branch: issue-5-delete' "$work/repo"
transcript 2 tester 10:01 'Issue: 50' "$work/repo"
transcript 3 planner 10:01 'Issue: 5' "$work/repo"
transcript 4 tester 10:01 'Issue: 5' "$work/other"
transcript 5 tester 09:00 'Issue: 5' "$work/repo"
expect 'no trial, no record' 0 'No modelTrial' peppeli record-run 5 'test' --since 2026-01-01T09:59:59Z
[[ -z $(git ls-remote origin) ]] || fail 'no trial, no record' 'pushed something'
config '{ "modelTrial": { "roles": ["test"], "models": ["haiku"] } }'
expect 'REQ-21-6, the first row' 0 'recorded' peppeli record-run 5 'test' --since 2026-01-01T09:59:59Z
config '{ "roles": { "test": { "model": "haiku" } }, "modelTrial": { "roles": ["test"], "models": ["sonnet"] } }'
expect 'REQ-21-6, a second row' 0 'recorded' peppeli record-run 5 'test' --since 2026-01-01T09:59:59Z
# 20 input, 1000 output, 100000 read and 2000 one-hour cache writes at Sonnet's prices.
want='5,test,5,claude-sonnet-5-6,2,20,1000,100000,2000,0.0280,30,success,,local,'
[[ $(git -C "$work/origin.git" show bookkeeping:costs.csv | cut -d, -f2-) == "$(node "$root/scripts/costs.mjs" header | cut -d, -f2-)
$want
${want}sonnet" ]] || fail 'REQ-21-6' "$(git -C "$work/origin.git" show bookkeeping:costs.csv)"
[[ $(git status --short) == '?? peppeli.config.json' ]] || fail 'REQ-21-6' "the working tree changed: $(git status --short)"
expect 'no transcript' 1 'no transcript' peppeli record-run 5 develop --since 2026-01-01T09:59:59Z
git remote set-url origin "$work/gone.git"
expect 'no remote' 1 'not recorded' peppeli record-run 5 'test' --since 2026-01-01T09:59:59Z
git remote set-url origin "$work/origin.git"

# REQ-21-7
verdicts() { # verdicts <name> <subject:verdict, one per line>
	local got
	got=$(peppeli trust verdicts 9 | cut -d, -f14,15 | tr , :)
	[[ $got == "$2" ]] || fail "$1" "$got"
}
planner='### Planner: two scenarios

Next: `status:needs-approval`'
issue "$good" status:reviewed
merged 'app/acme-approver' true
say 08:00 'claude[bot]' "$planner"
at 08:01 status:needs-approval
say 08:10 owner 'Keep the button'
say 08:11 owner 'And make it red'
say 08:20 'claude[bot]' "$planner"
at 08:30 status:approved
at 09:00 status:needs-dev
at 09:30 status:needs-review
review 10:00 owner APPROVED ''
verdicts 'REQ-21-7' 'scenarios:changes asked
scenarios:approved
pr:approved'

issue "$good" status:reviewed
at 08:01 status:needs-approval
say 08:10 owner 'What about undo?'
say 08:20 'claude[bot]' "$planner
<!-- verdict:question -->"
say 08:25 owner 'ok'
say 08:26 'claude[bot]' '### Planner: approved

Next: `status:approved`'
at 08:30 status:approved
at 09:00 status:blocked
at 09:10 status:approved
verdicts 'a question, a yes and a restart; the approver alone on the PR' 'scenarios:approved'

issue "$good" status:reviewed local
at 08:01 status:needs-approval
say 08:10 owner '### Human: changes asked'
say 08:20 owner "$planner"
say 08:29 owner '### Human: approved'
at 08:30 status:approved
say 10:00 owner 'Nit: the name' pr-comments.json
merged owner false
verdicts 'a local issue, where agents write as the human' 'scenarios:changes asked
scenarios:approved
pr:approved'

issue "$good" status:reviewed
at 08:30 status:approved
say 10:00 owner 'Too small' pr-comments.json
review 10:01 owner CHANGES_REQUESTED 'See above'
say 10:02 'sonarqubecloud[bot]' 'Passed' pr-conversation.json
say 10:03 owner 'And too red' pr-conversation.json
say 10:10 'claude[bot]' '### Triage: two fixes'
say 11:00 owner 'Still red' pr-conversation.json
verdicts 'two rounds on the PR' 'scenarios:approved
pr:changes asked
pr:changes asked
pr:approved'

echo '[]' > "$STUB_DIR/timeline.json"
minute=10
for label in needs-dev needs-review needs-dev needs-review needs-tests needs-dev blocked needs-dev; do
	at "12:$((minute++))" "status:$label"
done
[[ $(peppeli trust pr 9 | cut -d, -f13) == 2 ]] || fail 'times back to the developer' "$(peppeli trust pr 9)"

# REQ-21-8
expect 'the report' 0 '' peppeli model-report --costs "$root/scripts/fixtures/model-trial/costs.csv" --trust "$root/scripts/fixtures/model-trial/trust.csv"
diff -u "$root/scripts/fixtures/model-trial/expected.md" - <<< "$out" || fail 'REQ-21-8' 'the report differs'
expect 'the report from the branch' 0 'No merged issues with a model trial' peppeli model-report

[[ $failed -eq 0 ]] && echo 'model trial ok'
exit "$failed"
