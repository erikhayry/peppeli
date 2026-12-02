#!/usr/bin/env bash
# WIP limit for the agent pipeline (issue erikhayry/tusch#77, raised to 5 in erikhayry/tusch#183;
# docs/rules/workflow.md).
#
# An issue is "in progress" from the moment the tester starts until it is merged
# or closed: open, labelled status:approved or status:needs-tests (and not
# `queued`), status:needs-dev, status:needs-review, status:reviewed or
# status:needs-human. Waiting for the human's approval of the scenarios
# (status:needs-approval) takes no slot.
#
#   pipeline-wip.sh full [exclude]  exit 0 if the limit issues (other than
#                                   `exclude`) are in progress, 1 otherwise
#   pipeline-wip.sh limit           print the effective limit (WIP_LIMIT, else `wipLimit` in the config)
#   pipeline-wip.sh free            print the free slots (0 when full)
#   pipeline-wip.sh next [n]       print up to n oldest queued issues, one per
#                                   line, oldest first (default 1)
#
# Needs gh with GH_REPO set (or run inside the repo).
set -euo pipefail

source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
limit=${WIP_LIMIT:-$(cfg wipLimit)}

in_progress() {
	local exclude=${1:-}
	{
		local label
		for label in status:approved status:needs-tests; do
			gh issue list --state open --label "$label" --limit 100 \
				--json number,labels --jq '.[] | select([.labels[].name] | index("queued") | not) | .number'
		done
		for label in status:needs-dev status:needs-review status:reviewed status:needs-human; do
			gh issue list --state open --label "$label" --limit 100 --json number --jq '.[].number'
		done
	} | sort -u | grep -vx "${exclude:-none}" || true
}

count_in_progress() {
	in_progress "${1:-}" | grep -c . || true
}

case "${1:-}" in
	full)
		count=$(count_in_progress "${2:-}")
		echo "WIP: $count in progress (limit $limit)" >&2
		[ "$count" -ge "$limit" ]
		;;
	limit)
		echo "$limit"
		;;
	free)
		count=$(count_in_progress)
		echo $((limit > count ? limit - count : 0))
		;;
	next)
		n=${2:-1}
		# $n goes into the jq filter, so only a plain positive integer is allowed.
		[[ $n =~ ^[1-9][0-9]*$ ]] || {
			echo "next: count must be a positive integer, got '$n'" >&2
			exit 2
		}
		# Queued issues wait for /test: approved scenarios, or a bug sent straight to tests.
		gh issue list --state open --label queued --limit 100 --json number,createdAt,labels \
			--jq "[.[] | select([.labels[].name] | index(\"status:approved\") or index(\"status:needs-tests\"))] | sort_by(.createdAt) | .[0:$n][] | .number"
		;;
	*)
		echo "usage: $0 full [exclude] | limit | free | next [n]" >&2
		exit 2
		;;
esac
