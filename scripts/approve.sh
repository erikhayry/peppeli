#!/usr/bin/env bash
# The approver: approves a clean pipeline PR and turns on auto-merge, or hands it
# to the human with the reasons. No AI: every condition is a fact to read.
#
#   approve.sh
#
# Run by pipeline.yml's `prs` job after the bounces, when a CI run completes and on
# the schedule. It scans every open PR on a branch issue-<n>-… whose issue is
# status:reviewed (the reviewer found nothing blocking) and reads its newest commit:
#
#   a check still running        left alone; the next run looks again
#   `test` or SonarCloud failed  left alone; checks-bounce.sh sends it to /develop
#   something needs a human      one comment listing why, then status:needs-human:
#                                another check failed, the reviewer left notes,
#                                SonarCloud found new issues, a file under
#                                `approve.humanPaths` changed (e.g. screenshots),
#                                workflow or agent files changed, or there is no
#                                approver App
#   clean                        approves that commit as the approver App
#                                (APPROVER_TOKEN) and turns on auto-merge; the issue
#                                stays status:reviewed until the merge closes it
#
# The PR author (the agents' App) can't approve its own PR, so the approver is a
# second App. Its approval names the commit, and a commit it approved is skipped.
# A push dismisses the approval (branch protection: "Dismiss stale pull request
# approvals"), and the next run approves the new commit once its checks pass.
#
# Needs gh (GH_TOKEN, GH_REPO), node and curl. With APPROVE_FIXTURES=<case dir>
# everything is read from that directory, and with DRY_RUN=1 changes are printed,
# not made; the contract is in check-bounce-fixtures.sh.
set -euo pipefail

root=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
source "$root/bounce-lib.sh"

fixtures=${APPROVE_FIXTURES:-}
check_name=$(cfg ci.check)
sonar_project=${SONAR_PROJECT:-$(cfg sonar.project)}
human_paths=$(cfg approve.humanPaths)
method=$(cfg approve.mergeMethod)
approver_token=${APPROVER_TOKEN:-}
approved_marker='<!-- peppeli-approved:'
# Files that steer the agents themselves (protocol, "Workflow and agent files").
protected='^(\.github/|\.claude/|peppeli\.config\.json$)'

from_fixture_or() {
	local file=$1
	shift
	if [[ -n $fixtures ]]; then
		cat "$fixtures/$file"
	else
		"$@"
	fi
}

# Prints the state of commit $1's checks: `pending` while any is running, else
# `failed:<names>` naming the failed checks (tab-separated), else `passed`. The
# required check and SonarCloud print `bounce` when they failed: checks-bounce.sh
# handles those.
check_state() {
	from_fixture_or "checks/$1.json" gh api "repos/$GH_REPO/commits/$1/check-runs?per_page=100" | node -e '
		const runs = JSON.parse(require("fs").readFileSync(0, "utf8")).check_runs ?? [];
		const [required, sonar] = process.argv.slice(1);
		const newest = new Map();
		for (const run of runs.sort((a, b) => a.id - b.id)) newest.set(run.name, run);
		const latest = [...newest.values()];
		const ok = new Set(["success", "neutral", "skipped"]);
		const isBounced = (run) => (run.name === required && run.app?.slug === "github-actions") || (sonar && run.app?.slug === "sonarqubecloud");
		// Cancelled: a newer run replaced it and has not reported yet.
		const waiting = !latest.some((run) => run.name === required) || (sonar && !latest.some((run) => run.app?.slug === "sonarqubecloud"));
		if (waiting || latest.some((run) => run.status !== "completed" || run.conclusion === "cancelled")) {
			console.log("pending");
		} else if (latest.some((run) => isBounced(run) && !ok.has(run.conclusion))) {
			console.log("bounce");
		} else {
			const failed = latest.filter((run) => !ok.has(run.conclusion)).map((run) => run.name);
			console.log(failed.length ? `failed:${failed.join("\t")}` : "passed");
		}
	' "$check_name" "$sonar_project"
}

# Prints the files PR $1 changes, one per line.
changed_files() {
	from_fixture_or "files/$1.txt" gh pr diff "$1" --name-only
}

# Prints the number of notes in the reviewer's latest comment on the issue JSON $1
# (`<!-- review-notes: <n> -->`); 0 when it has none.
review_notes() {
	printf '%s' "$1" | node -e '
		const { comments = [] } = JSON.parse(require("fs").readFileSync(0, "utf8"));
		const marks = comments.map((c) => /<!-- review-notes: (\d+) -->/.exec(c.body)).filter(Boolean);
		console.log(marks.length ? marks[marks.length - 1][1] : 0);
	'
}

# Prints "<issues> <hotspots>": what SonarCloud found on PR $1 and nobody resolved.
sonar_findings() {
	if [[ -n $fixtures ]]; then
		node -e 'const s = require(process.argv[1]); console.log(`${s.issues} ${s.hotspots}`);' "$fixtures/sonar/$1.json"
		return
	fi
	local api='https://sonarcloud.io/api' issues hotspots
	issues=$(curl --proto '=https' --tlsv1.2 -fsS "$api/issues/search?componentKeys=$sonar_project&pullRequest=$1&resolved=false&ps=1" |
		node -e 'console.log(JSON.parse(require("fs").readFileSync(0, "utf8")).total ?? 0)') || issues=0
	hotspots=$(curl --proto '=https' --tlsv1.2 -fsS "$api/hotspots/search?projectKey=$sonar_project&pullRequest=$1&status=TO_REVIEW&ps=1" |
		node -e 'console.log(JSON.parse(require("fs").readFileSync(0, "utf8")).paging?.total ?? 0)') || hotspots=0
	echo "$issues $hotspots"
}

# Succeeds when the approver has approved commit $2 of PR $1.
already_approved() {
	from_fixture_or "reviews/$1.json" gh api "repos/$GH_REPO/pulls/$1/reviews?per_page=100" | node -e '
		const reviews = JSON.parse(require("fs").readFileSync(0, "utf8"));
		const [sha, marker] = process.argv.slice(1);
		process.exit(reviews.some((r) => r.state === "APPROVED" && r.commit_id === sha && (r.body ?? "").includes(marker)) ? 0 : 1);
	' "$2" "$approved_marker"
}

# Prints the paths among stdin that match approve.humanPaths (globs, `*` matches `/`).
human_files() {
	local path pattern
	while IFS= read -r path; do
		while IFS= read -r pattern; do
			# shellcheck disable=SC2053 # the pattern is a glob on purpose
			if [[ -n $pattern && $path == $pattern ]]; then
				printf '%s\n' "$path"
				break
			fi
		done <<< "$human_paths"
	done
}

# Prints "<count> (`a`, `b`, …)": how many lines stdin has, and the first three.
summarise() {
	node -e '
		const lines = require("fs").readFileSync(0, "utf8").split("\n").filter(Boolean);
		const shown = lines.slice(0, 3).map((l) => "`" + l + "`").join(", ");
		console.log(`${lines.length} (${shown}${lines.length > 3 ? ", …" : ""})`);
	'
}

hand_to_human() {
	local issue=$1 pr=$2
	shift 2
	{
		echo '### Approver: needs you'
		echo
		echo "Do next: $(mention)look at PR #$pr, then merge it or comment what to change."
		echo
		local n=1 reason
		for reason in "$@"; do
			echo "$n. $reason"
			n=$((n + 1))
		done
		echo
		echo 'Next: `status:needs-human`'
	} > approve-comment.md
	bounce_comment "$issue" approve-comment.md
	bounce_gh issue edit "$issue" --remove-label status:reviewed --add-label status:needs-human
}

approve() {
	local issue=$1 pr=$2 sha=$3 json=$4 draft=${5:-}
	if already_approved "$pr" "$sha"; then
		echo "PR #$pr: $sha is approved already."
		return
	fi
	# /develop opens the PR as a draft and the reviewer marks it ready. One it left a
	# draft can't auto-merge.
	if [[ $draft == true ]]; then
		bounce_gh pr ready "$pr"
	fi
	GH_TOKEN=$approver_token bounce_gh api "repos/$GH_REPO/pulls/$pr/reviews" -f event=APPROVE -f commit_id="$sha" \
		-f body="Checks pass, the review is clean and nothing needs a human. $approved_marker$sha -->"
	if ! GH_TOKEN=$approver_token bounce_gh pr merge "$pr" --auto "--$method" --match-head-commit "$sha"; then
		hand_to_human "$issue" "$pr" 'Approved, but auto-merge could not be turned on (Settings → General → Allow auto-merge). Merge it yourself.'
		return
	fi
	# One comment per issue; re-approvals after a merge of the default branch stay quiet.
	if ! printf '%s' "$json" | grep -qF '### Approver: approved'; then
		{
			echo "### Approver: approved PR #$pr"
			echo
			echo 'Do next: nothing. It merges once every check passes.'
			echo
			echo 'Next: `status:reviewed` until the merge closes the issue'
		} > approve-comment.md
		bounce_comment "$issue" approve-comment.md
	fi
}

while IFS=$'\t' read -r pr branch sha draft; do
	if [[ ! $branch =~ ^issue-([0-9]+)- ]]; then
		continue
	fi
	issue=${BASH_REMATCH[1]}
	json=$(from_fixture_or "issues/$issue.json" gh issue view "$issue" --json labels,comments) || {
		echo "Could not read issue #$issue for PR #$pr; skipped."
		continue
	}
	if ! printf '%s' "$json" | bounce_label_names | grep -qx status:reviewed; then
		continue
	fi

	state=$(check_state "$sha") || {
		echo "Could not read the checks of PR #$pr; skipped."
		continue
	}
	case "$state" in
		pending)
			echo "PR #$pr: checks still running on $sha; nothing to do yet."
			continue
			;;
		bounce)
			echo "PR #$pr: a required check failed on $sha; checks-bounce.sh sends it back."
			continue
			;;
	esac

	reasons=()
	if [[ $state == failed:* ]]; then
		reasons+=("Failed checks: $(tr '\t' '\n' <<< "${state#failed:}" | summarise)")
	fi
	notes=$(review_notes "$json")
	if [[ $notes -gt 0 ]]; then
		reasons+=("The reviewer left $notes note(s) on the PR.")
	fi
	if [[ -n $sonar_project ]]; then
		read -r issues hotspots < <(sonar_findings "$pr")
		if [[ $((issues + hotspots)) -gt 0 ]]; then
			reasons+=("SonarCloud: $issues new issue(s), $hotspots hotspot(s) to review.")
		fi
	fi
	files=$(changed_files "$pr")
	visual=$(human_files <<< "$files")
	if [[ -n $visual ]]; then
		reasons+=("Files that need your eyes: $(summarise <<< "$visual")")
	fi
	agent_files=$(grep -E "$protected" <<< "$files" || true)
	if [[ -n $agent_files ]]; then
		reasons+=("Workflow or agent files changed: $(summarise <<< "$agent_files")")
	fi
	if [[ ${#reasons[@]} -eq 0 && -z $approver_token ]]; then
		reasons+=('No approver App is set up (APPROVER_CLIENT_ID, APPROVER_PRIVATE_KEY), so nothing could approve it.')
	fi

	if [[ ${#reasons[@]} -gt 0 ]]; then
		echo "PR #$pr: ${#reasons[@]} reason(s) for a human."
		hand_to_human "$issue" "$pr" "${reasons[@]}"
	else
		echo "PR #$pr: clean on $sha."
		approve "$issue" "$pr" "$sha" "$json" "$draft"
	fi
done < <(from_fixture_or prs.json gh pr list --state open --limit 500 --json number,headRefName,headRefOid,isCrossRepository,isDraft | node -e '
	const prs = JSON.parse(require("fs").readFileSync(0, "utf8"));
	// A fork may name its branch issue-<n>-… too; only branches of this repo are pipeline PRs.
	for (const p of prs) if (!p.isCrossRepository) console.log([p.number, p.headRefName, p.headRefOid, p.isDraft === true].join("\t"));
')
