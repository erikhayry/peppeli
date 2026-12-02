#!/usr/bin/env bash
# Sourced by the pipeline scripts: where peppeli is, and the project's config.
# PEPPELI_CONFIG (set by the workflows) points at the default branch's copy;
# otherwise the config at the root of the current git repository is used.
PEPPELI_ROOT=${PEPPELI_ROOT:-$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)}
export PEPPELI_ROOT

# One config value (`cfg ci.workflow`); a list prints one item per line.
cfg() {
	node "$PEPPELI_ROOT/bin/peppeli.mjs" config "$1"
}

# Mentions of the people in `notify` ("@a @b ", with a trailing space), or nothing.
# Put in front of a line that asks a human to act, so they get a notification.
mention() {
	local logins
	logins=$(cfg notify | sed -n 's/^\(.\)/@\1/p' | paste -sd' ' -)
	if [[ -n $logins ]]; then
		printf '%s ' "$logins"
	fi
}
