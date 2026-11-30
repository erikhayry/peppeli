#!/usr/bin/env bash
# Merges a ref (main) into the checked-out branch and resolves the conflicts that
# need no judgement, so a waiting PR doesn't go back to an agent for them. What
# counts as such is the project's `merge` config (peppeli.config.json):
#
#   merge.json               flat JSON maps, merged per key (merge-json.mjs)
#   merge.union              both sides' lines are kept (git's union merge); e.g.
#                            the requirements ledger, whose check catches a real clash
#   merge.regenerate.paths   generated files (screenshot baselines): main's version
#                            is taken, and the caller must render them again
#
#   merge-main.sh <ref>
#
# Prints one line per outcome: `up-to-date`, `merged`, `regenerate:<path>` for each
# generated file to render again, or `conflict:<path>` for each file it can't resolve.
# Exits 0 with the merge committed (or nothing to do), and 3 with the merge aborted
# and the branch untouched. Needs a committer identity (git config user.*).
#
# The merge drivers are registered in this clone only (.git/config and
# .git/info/attributes), not in .gitattributes: a driver named there but missing
# from a developer's config would silently fall back to a normal merge.
set -euo pipefail

ref=${1:?usage: merge-main.sh <ref>}
root=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
source "$root/lib.sh"
# One glob per line (bash 3.2 on macOS has no mapfile).
regenerate=$(cfg merge.regenerate.paths)

if git merge-base --is-ancestor "$ref" HEAD; then
	echo up-to-date
	exit 0
fi

git config merge.peppeli-json.name 'Per-key merge of flat JSON maps'
git config merge.peppeli-json.driver "node '$root/merge-json.mjs' %O %A %B"
attributes=$(git rev-parse --git-path info/attributes)
mkdir -p "$(dirname "$attributes")"
{
	cfg merge.json | sed 's/$/ merge=peppeli-json/'
	cfg merge.union | sed 's/$/ merge=union/'
} > "$attributes"

# Whether a path is a generated file (merge.regenerate.paths: shell globs, where `*`
# also matches `/`).
is_generated() {
	local pattern
	while IFS= read -r pattern; do
		# shellcheck disable=SC2053 # the pattern is a glob on purpose
		if [[ -n $pattern && $1 == $pattern ]]; then
			return 0
		fi
	done <<< "$regenerate"
	return 1
}

branch=$(git branch --show-current)
message="Merge ${ref#origin/} into ${branch:-HEAD}"

if git merge --no-ff --no-commit "$ref" > /dev/null 2>&1; then
	git commit --quiet --no-verify -m "$message"
	echo merged
	exit 0
fi

unresolved=()
generated=()
while IFS= read -r file; do
	if is_generated "$file"; then
		# Stage 3 is main's version; it is missing when main deleted the file.
		if git cat-file -e ":3:$file" 2> /dev/null; then
			git checkout --quiet --theirs -- "$file"
			git add -- "$file"
		else
			git rm --quiet -- "$file"
		fi
		generated+=("$file")
	else
		unresolved+=("$file")
	fi
done < <(git diff --name-only --diff-filter=U)

if [[ ${#unresolved[@]} -gt 0 ]]; then
	git merge --abort
	printf 'conflict:%s\n' "${unresolved[@]}"
	exit 3
fi

git commit --quiet --no-verify -m "$message" \
	-m "Resolved by the pipeline (peppeli merge-main.sh). Generated files that conflicted were taken from main and are rendered again in the next commit."
echo merged
if [[ ${#generated[@]} -gt 0 ]]; then
	printf 'regenerate:%s\n' "${generated[@]}"
fi
