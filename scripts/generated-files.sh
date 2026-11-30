#!/usr/bin/env bash
# Filters paths (one per line on stdin) down to the project's generated files
# (`merge.regenerate.paths`: shell globs where `*` also matches `/`). Paths that
# leave the repository or point into .git are dropped whatever the globs say, since
# the regenerate workflow uses this list to decide what it may commit.
#
#   git ls-files --modified --others | generated-files.sh
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

patterns=$(cfg merge.regenerate.paths)
while IFS= read -r path; do
	case "$path" in
		'' | /* | ../* | */../* | *'/..' | .git/* | */.git/*) continue ;;
	esac
	while IFS= read -r pattern; do
		# shellcheck disable=SC2053 # the pattern is a glob on purpose
		if [[ -n $pattern && $path == $pattern ]]; then
			printf '%s\n' "$path"
			break
		fi
	done <<< "$patterns"
done
