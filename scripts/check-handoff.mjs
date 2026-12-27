// Checks that a role handed its issue on in a comment the next one can act on.
//
//   peppeli check-handoff <n> [--since <ISO time>]
//
// The newest agent comment must have a "### <Role>:" heading, "Do next:" and
// "Next: `status:<s>`", and the issue must have got that status. Roles comment first
// and then move the label (the move starts the next role), so a comment belongs to the
// newest move when it was written after the move before it. --since (when the run or the
// subagent started) asks for a comment newer than that instead.
//
// Prints one line per problem. Exits 0 when the hand-off is fine, 1 when it isn't, and
// 2 when GitHub couldn't be read.
import { labelNames, readComments, readIssue, statusHistory } from '../lib/issue.mjs';

const args = process.argv.slice(2);
const n = args[0];
const since = args[1] === '--since' ? args[2] : '';
if (!/^\d+$/.test(n ?? '') || (args.length > 1 && !since)) {
	console.error('usage: peppeli check-handoff <n> [--since <ISO time>]');
	process.exit(2);
}

// Locally agents comment as the human, so the heading tells; the scripts' own comments
// ("### Pipeline: …", "### Approver: …") and the human's answers are not a role's.
const ROLE = /^### (?!Pipeline:|Approver:|Human:)[A-Z][\w -]*:/m;
const byAgent = (comment) =>
	comment.user?.login === 'claude[bot]' ||
	(comment.user?.login !== 'github-actions[bot]' && ROLE.test(comment.body ?? ''));

function check() {
	const status = labelNames(readIssue(n)).find((label) => label.startsWith('status:')) ?? '';
	const moves = statusHistory(n);
	const comment = readComments(n)
		.filter(byAgent)
		.sort((a, b) => a.created_at.localeCompare(b.created_at))
		.at(-1);
	const after = since || (moves.at(-2)?.at ?? '');
	if (!comment || comment.created_at < after) {
		return ['The label moved with no comment'];
	}
	const problems = [];
	if (!ROLE.test(comment.body)) {
		problems.push('The comment has no "### <Role>:" heading');
	}
	if (!/^[ \t*]*Do next:?\**:?[ \t]*[^\s*:]/m.test(comment.body)) {
		problems.push("The comment doesn't say what to do next");
	}
	// The first move after the comment is the role's own; a script or a human may have
	// moved the issue on since.
	const moved = moves.find(({ at }) => at >= comment.created_at)?.label ?? status;
	const next = /^[ \t*]*Next:?\**:?[ \t]*`?(status:[\w-]+)/m.exec(comment.body)?.[1];
	if (!next) {
		problems.push("The comment doesn't name the next status");
	} else if (next !== moved) {
		problems.push('The comment and the label disagree');
	}
	return problems;
}

try {
	const problems = check();
	if (problems.length > 0) {
		console.log(problems.join('\n'));
		process.exit(1);
	}
	console.log('hand-off ok');
} catch (error) {
	console.error(error.message);
	process.exit(2);
}
