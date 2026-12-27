#!/usr/bin/env bash
# Checks the config loader and the per-role settings (lib/config.mjs, lib/roles.mjs)
# through the `peppeli` command, the way workflows and scripts call them.
set -uo pipefail

root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
failed=0
peppeli() { node "$root/bin/peppeli.mjs" "$@"; }

# expect <name> <want> <command…>: the command's output must equal <want>.
expect() {
	local name=$1 want=$2 got
	shift 2
	got=$("$@" 2>&1)
	if [[ $got != "$want" ]]; then
		printf 'FAIL %s:\n  want: %s\n  got:  %s\n' "$name" "$want" "$got"
		failed=1
	fi
}

# No config file: every default.
export PEPPELI_CONFIG=$work/missing.json
expect default-check-name test peppeli config ci.check
expect default-wip-limit 5 peppeli config wipLimit
expect default-agent-timeout 60 peppeli config agentTimeout
expect default-gates false peppeli config gates
echo '{ "gates": true, "testFiles": ["spec/*"] }' > "$work/gates.json"
expect gates-on "$work/gates.json: ok" env PEPPELI_CONFIG="$work/gates.json" node "$root/bin/peppeli.mjs" config check
expect default-list '' peppeli config commands.checks
expect develop-defaults "model=haiku
turns=150
tools=Read,Grep,Glob,Write,Edit,Bash" peppeli role develop
expect default-merge-method merge peppeli config approve.mergeMethod
expect default-notify '' peppeli config notify
expect default-feature-suffix .feature peppeli config requirements.featureSuffixes
expect audit-defaults model=opus bash -c "node '$root/bin/peppeli.mjs' role tech-lead audit | sed -n 1p"

# A project's overrides merge into the defaults.
cat > "$work/config.json" <<'JSON'
{
	"ci": { "check": "build" },
	"commands": { "checks": ["pnpm run lint", "pnpm run check"], "listTests": "pnpm exec playwright test --list --grep" },
	"tools": ["mcp__svelte__autofixer"],
	"roles": { "develop": { "model": "sonnet" }, "audit": { "turns": 80 } },
	"requirements": false
}
JSON
export PEPPELI_CONFIG=$work/config.json
expect override-check build peppeli config ci.check
expect kept-default ci.yml peppeli config ci.workflow
expect list "pnpm run lint
pnpm run check" peppeli config commands.checks
expect disabled false peppeli config requirements
expect develop-override "model=sonnet
turns=150
tools=Read,Grep,Glob,Write,Edit,Bash,mcp__svelte__autofixer" peppeli role develop
# Extra tools go to the shell roles only.
expect plan-no-extra-tools 0 bash -c "node '$root/bin/peppeli.mjs' role plan | grep -c mcp__ || true"
expect audit-turns turns=80 bash -c "node '$root/bin/peppeli.mjs' role tech-lead audit | sed -n 2p"
expect tech-lead-list-tests 1 bash -c "node '$root/bin/peppeli.mjs' role tech-lead | grep -c 'Bash(pnpm exec playwright test --list --grep:\*)'"

# Mistakes are named, not ignored.
echo '{ "wipLimit": "5", "comands": {}, "roles": { "deploy": {} } }' > "$work/bad.json"
export PEPPELI_CONFIG=$work/bad.json
expect invalid "$work/bad.json:
  wipLimit: expected a number
  comands: unknown key
  roles.deploy: unknown role (one of plan, test, develop, reviewer, triage, tech-lead, audit)" peppeli config check
echo '{ "approve": { "mergeMethod": "fast-forward" } }' > "$work/method.json"
expect bad-merge-method "$work/method.json:
  approve.mergeMethod: one of merge, squash, rebase" bash -c "PEPPELI_CONFIG='$work/method.json' node '$root/bin/peppeli.mjs' config check"
echo '{ "notify": ["@erik", "acme/leads", "ok-name"] }' > "$work/notify.json"
expect bad-notify "$work/notify.json:
  notify: \"@erik\" is not a GitHub login or org/team (no @)" bash -c "PEPPELI_CONFIG='$work/notify.json' node '$root/bin/peppeli.mjs' config check"
echo '{ "modelTrial": { "roles": ["deploy"], "models": ["haiku --x"] } }' > "$work/trial.json"
expect bad-trial "$work/trial.json:
  modelTrial.roles: unknown role \"deploy\" (one of plan, test, develop, reviewer, triage)
  modelTrial.models: \"haiku --x\" is not a model name" bash -c "PEPPELI_CONFIG='$work/trial.json' node '$root/bin/peppeli.mjs' config check"
echo '{ "modelTrial": { "roles": ["test"] } }' > "$work/trial.json"
expect half-trial "$work/trial.json:
  modelTrial: needs both roles and models" bash -c "PEPPELI_CONFIG='$work/trial.json' node '$root/bin/peppeli.mjs' config check"
echo '{ nope' > "$work/broken.json"
expect broken-json-fails 1 bash -c "PEPPELI_CONFIG='$work/broken.json' node '$root/bin/peppeli.mjs' config >/dev/null 2>&1; echo \$?"

if [[ $failed -eq 0 ]]; then
	echo "config ok"
fi
exit $failed
