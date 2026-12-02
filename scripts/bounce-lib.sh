#!/usr/bin/env bash
# Shared by the scripts pipeline.yml runs (sync-branches.sh, conflict-bounce.sh,
# checks-bounce.sh, sonar-bounce.sh): the guard, the round count, the comment and
# the hand-off. Sourced, so it runs nothing itself.
#
# DRY_RUN=1 prints each change instead of making it, and prints the comment body
# with `| ` prefixes; check-bounce-fixtures.sh relies on that output.
#
# A label change made with GITHUB_TOKEN starts no runs, so the hand-off ends with
# a dispatch of the agents workflow (`workflows.agents` in the config).

source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

# Mutating gh calls go through here so DRY_RUN can print them.
bounce_gh() {
	if [[ -n ${DRY_RUN:-} ]]; then
		echo "DRY_RUN: gh $*"
	else
		gh "$@"
	fi
}

# JSON is read with node, not jq: node is on every runner and every machine that
# runs peppeli, and jq is not.

# Prints the label names of the issue JSON on stdin, one per line.
bounce_label_names() {
	node -e 'const d = JSON.parse(require("fs").readFileSync(0, "utf8")); for (const l of d.labels) console.log(l.name);'
}

# The states in which an issue's PR is open and waits: for the approver
# (status:reviewed) or for the human (status:needs-human).
BOUNCE_WAITING='status:reviewed status:needs-human'

# Succeeds when the issue's PR waits, and sets BOUNCE_STATUS to its status label.
# $1 is the issue number, $2 the JSON of `gh issue view --json labels,comments`.
# Otherwise logs why and fails.
bounce_is_waiting() {
	local issue=$1 json=$2 names status label
	names=$(printf '%s' "$json" | bounce_label_names)
	for label in $BOUNCE_WAITING; do
		if printf '%s\n' "$names" | grep -qx "$label"; then
			BOUNCE_STATUS=$label
			return 0
		fi
	done
	status=$(printf '%s\n' "$names" | grep '^status:' | paste -sd ' ' - || true)
	echo "Issue #$issue is not waiting (status:reviewed or status:needs-human; now: ${status:-no status label}); left alone."
	return 1
}

# Prints how many comments of the issue JSON $2 start with the round marker $1.
bounce_rounds() {
	printf '%s' "$2" | node -e '
		const marker = process.argv[1];
		const d = JSON.parse(require("fs").readFileSync(0, "utf8"));
		console.log(d.comments.filter((c) => c.body.startsWith(marker)).length);
	' "$1"
}

# Posts the comment in file $2 on issue $1. BOUNCE_FOOTER, when set, is appended
# first: checks-bounce.sh uses it to mark the commit a bounce was for.
bounce_comment() {
	if [[ -n ${BOUNCE_FOOTER:-} ]]; then
		printf '\n%s\n' "$BOUNCE_FOOTER" >> "$2"
	fi
	bounce_gh issue comment "$1" --body-file "$2"
	if [[ -n ${DRY_RUN:-} ]]; then
		sed 's/^/| /' "$2"
	fi
}

# Hands the issue on after a bounce: to /develop, or to status:blocked once the
# issue has been bounced max_rounds times. $1 issue, $2 rounds so far, $3 max.
bounce_hand_off() {
	local issue=$1 rounds=$2 max_rounds=$3
	if [[ "$rounds" -ge "$max_rounds" ]]; then
		bounce_gh issue edit "$issue" --remove-label "${BOUNCE_STATUS:-status:needs-human}" --add-label status:blocked
	else
		bounce_gh issue edit "$issue" --remove-label "${BOUNCE_STATUS:-status:needs-human}" --add-label status:needs-dev
		bounce_gh workflow run "$(cfg workflows.agents)" --ref "${BRANCH:-$(cfg defaultBranch)}" -f issue="$issue"
	fi
}
