#!/usr/bin/env bash
# Runs hook.mjs on recorded tool calls, as Claude Code does, in a temporary repository
# with a stubbed `gh`. Exit 2 blocks the call, 0 lets it go on.
# shellcheck disable=SC2154 # issue-cases-lib.sh sets root, work, good, out and failed
set -uo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/issue-cases-lib.sh"
unset PEPPELI_CONFIG

git init --quiet "$work/repo"
cd "$work/repo" || exit 1
work_repo=$PWD
echo '{ "gates": true }' > peppeli.config.json
printf '%s' "$good" > good.md
echo 'It is broken' > bad.md
git add -A
git commit --quiet -m base
git remote add origin git@github.com:o/r.git

call() { # call <tool> <input json> [agent id]: the hook's input
	jq -n --arg cwd "$work_repo" --arg tool "$1" --argjson input "$2" --arg agent "${3:-}" \
		'{session_id: "s", hook_event_name: "PreToolUse", cwd: $cwd, tool_name: $tool, tool_input: $input}
		 + (if $agent == "" then {} else {agent_id: $agent, agent_type: "peppeli:developer"} end)' |
		node "$root/bin/peppeli.mjs" hook
}
bash_call() { call Bash "$(jq -n --arg c "$1" '{command: $c}')"; }
edit() { call Edit "$(jq -n --arg p "$1" '{file_path: $p, old_string: "a", new_string: "b"}')" "${2:-}"; }

# --- gh issue create ---
expect 'a good body file' 0 '' bash_call 'gh issue create --title "Delete" --label type:feature --body-file good.md'
expect 'a bad body file' 2 'The issue has no goal' bash_call 'gh issue create --title "Bug" --body-file bad.md'
expect 'a bad body file after another command' 2 'The issue has no goal' bash_call 'git status && gh issue create -t Bug -F bad.md'
expect 'a bad inline body' 2 'no definition of done' bash_call "gh issue create --title Bug --body 'It is broken; fix it'"
expect 'no body' 2 'Write the issue body to a file' bash_call 'gh issue create --title Bug'
expect 'a raw idea' 0 '' bash_call 'gh issue create --title Bug --label local --label status:idea --body-file bad.md'
expect 'a raw idea with its labels in one' 0 '' bash_call 'gh issue create --title Bug --label=local,status:idea --body-file bad.md'
expect 'a bad body with other labels' 2 'The issue has no goal' bash_call 'gh issue create --title Bug --label local --label type:bug --body-file bad.md'
expect 'a bad body that names the label' 2 'The issue has no goal' bash_call 'gh issue create --title "Use status:idea" --body-file bad.md'
expect 'a missing file' 2 'Write the issue body to a file' bash_call 'gh issue create --title Bug --body-file nope.md'
expect 'a good heredoc' 0 '' bash_call "gh issue create --title Delete --body \"\$(cat <<'EOF2'
$good
EOF2
)\""
expect 'a bad heredoc on stdin' 2 'The issue has no goal' bash_call "gh issue create --title Bug --body-file - <<'EOF2'
It is broken
EOF2"
expect "another repository's issue" 0 '' bash_call 'gh issue create --repo erikhayry/peppeli --title Bug --body x'
expect 'only text about it' 0 '' bash_call "cat > notes.md <<'EOF2'
gh issue create --title x
EOF2
echo 'gh issue create --title x'"

# --- git commit and gh pr create ---
STUB_FAIL=1 expect 'a commit on main reads nothing' 0 '' bash_call 'git commit -m x'
issue "$good" status:needs-approval
expect 'a commit after a switch on the same line' 2 'Issue 5 was not approved' bash_call 'git switch -c issue-5-delete && git commit -m x'
git switch --quiet -c issue-5-delete
expect 'an unapproved commit' 2 'Issue 5 was not approved' bash_call 'git add -A && git commit -m "Delete a comic"'
expect 'an unapproved commit with -C' 2 'Issue 5 was not approved' bash_call "git -C $work_repo -c user.name=x commit -m x"
expect 'an unapproved PR' 2 'Issue 5 was not approved' bash_call 'gh pr create --draft --title x --body x'
expect 'other git commands' 0 '' bash_call 'git log --grep commit; git push -u origin HEAD'
at 09:00 status:approved
expect 'an approved commit' 0 '' bash_call 'git commit -m x'
expect 'an approved PR' 0 '' bash_call 'gh pr create --title x --body x'
issue 'It is broken'
at 09:00 status:approved
expect 'an approved issue without a goal' 2 'The issue has no goal' bash_call 'git commit -m x'
STUB_FAIL=1 expect 'GitHub unreachable' 2 "couldn't be read" bash_call 'git commit -m x'

# --- Edit and Write ---
expect 'an edit in the main session' 2 '/peppeli:run 5' edit "$work_repo/src/new/a.ts"
expect "an edit in a role's subagent" 0 '' edit "$work_repo/src/a.ts" agent-1
expect 'a comment body' 0 '' call Write "$(jq -n --arg p "$work_repo/.agent-tmp/answer.md" '{file_path: $p, content: "x"}')"
expect 'a file outside the repository' 0 '' edit "$work/elsewhere.md"
GITHUB_ACTIONS=true expect 'on GitHub' 0 '' edit "$work_repo/src/a.ts"
echo '{}' > peppeli.config.json
expect 'gates off' 0 '' edit "$work_repo/src/a.ts"
echo '{ "gates": true }' > peppeli.config.json
git switch --quiet main
expect 'an edit on main' 0 '' edit "$work_repo/src/a.ts"

[[ $failed -eq 0 ]] && echo 'hook ok'
exit "$failed"
