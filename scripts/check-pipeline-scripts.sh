#!/usr/bin/env bash
# Runs every check of the pipeline's scripts (`peppeli self-check`, peppeli's CI). There is no E2E layer for them, so each script has a check that runs it
# against fixtures, a stubbed `gh` or temporary git repositories. All of them run
# even when one fails, so one CI run shows every problem.
set -uo pipefail

root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
cd "$root" || exit 1
failed=0
# Every script reads this config, as a project's would (lib.sh).
export PEPPELI_CONFIG=$root/scripts/fixtures/peppeli.config.json PEPPELI_ROOT=$root

run() {
	if ! "$@"; then
		echo "FAIL: $*"
		failed=1
	fi
}

digest() {
	SKILL=develop TARGET=84 CONCLUSION=success RUN_URL=https://github.com/owner/repo/actions/runs/1001 \
		node scripts/costs.mjs digest scripts/fixtures/execution-sample.json | diff -u scripts/fixtures/digest-sample.json -
}
actions() {
	node scripts/costs.mjs actions scripts/fixtures/digests | diff -u scripts/fixtures/actions-expected.md -
}

run digest
run actions
run bash scripts/check-bounce-fixtures.sh
run bash scripts/check-sync-branches.sh
run bash scripts/check-main-health.sh
run bash scripts/check-wip-script.sh
run bash scripts/check-reconcile-gate.sh
run bash scripts/check-agent-commits-cases.sh
run bash scripts/check-config.sh
run bash scripts/check-requirements-cases.sh
run node scripts/check-skill-tools.mjs
run node scripts/check-init.mjs
run node scripts/schema.mjs check

exit $failed
