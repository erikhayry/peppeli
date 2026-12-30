// Checks that a role handed its issue on in a comment the next one can act on.
//
//   peppeli check-handoff <n> [--since <ISO time>] [--complete]
//
// The newest agent comment must have a "### <Role>:" heading, "Do next:" and
// "Next: `status:<s>`", and the issue must have got that status. Roles comment first
// and then move the label (the move starts the next role), so a comment belongs to the
// newest move when it was written after the move before it. --since (when the run or the
// subagent started) asks for a comment newer than that instead.
//
// Prints one line per problem. Exits 0 when the hand-off is fine, 1 when it isn't, and
// 2 when GitHub couldn't be read.
//
// With --complete, a hand-off that lacks only lines the pipeline can write itself exits 3
// and prints the comment that adds them. The role's comment is there and its label moved,
// so the label says what the missing lines would have. MENTION is who that comment mentions
// when the next step is a human's.
import { labelNames, readComments, readIssue, statusHistory } from '../lib/issue.mjs';

const args = process.argv.slice(2);
const n = args[0];
const complete = args.includes('--complete');
const rest = args.slice(1).filter((arg) => arg !== '--complete');
const since = rest[0] === '--since' ? rest[1] : '';
if (!/^\d+$/.test(n ?? '') || (rest.length > 0 && !since)) {
	console.error('usage: peppeli check-handoff <n> [--since <ISO time>] [--complete]');
	process.exit(2);
}

// Locally agents comment as the human, so the heading tells; the scripts' own comments
// ("### Pipeline: …", "### Approver: …") and the human's answers are not a role's.
const ROLE = /^### (?!Pipeline:|Approver:|Human:)[A-Z][\w -]*:/m;
const byAgent = (comment) =>
	comment.user?.login === 'claude[bot]' ||
	(comment.user?.login !== 'github-actions[bot]' && ROLE.test(comment.body ?? ''));

// What the next step is, per status a role hands on to. The others (a question, a block)
// need the role's own words, so they are never completed.
const mention = process.env.MENTION ? `${process.env.MENTION} ` : '';
const NEXT_STEP = {
	'status:needs-approval': `${mention}read the comment above, then approve the definition of done or comment what to change`,
	'status:needs-tests': 'nothing; `/test` goes on from the comment above',
	'status:needs-dev': 'nothing; `/develop` goes on from the comment above',
	'status:needs-review': 'nothing; `/reviewer` goes on from the comment above',
	'status:reviewed': 'nothing; the approver goes on from here',
};

const completion = (status, problems) => `### Pipeline: completed the hand-off

Do next: ${NEXT_STEP[status]}

${problems.map((problem) => `- ${problem}`).join('\n')}

Next: \`${status}\``;

/** The problems, and the status to complete the hand-off with when that is enough. */
function check() {
	const status = labelNames(readIssue(n)).find((label) => label.startsWith('status:')) ?? '';
	const moves = statusHistory(n);
	const comment = readComments(n)
		.filter(byAgent)
		.sort((a, b) => a.created_at.localeCompare(b.created_at))
		.at(-1);
	const after = since || (moves.at(-2)?.at ?? '');
	if (!comment || comment.created_at < after) {
		return { problems: ['The label moved with no comment'] };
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
	const move = moves.find(({ at }) => at >= comment.created_at) ?? moves.findLast(({ at }) => at >= after);
	const moved = moves.find(({ at }) => at >= comment.created_at)?.label ?? status;
	const next = /^[ \t*]*Next:?\**:?[ \t]*`?(status:[\w-]+)/m.exec(comment.body)?.[1];
	if (!next) {
		problems.push("The comment doesn't name the next status");
	} else if (next !== moved) {
		return { problems: [...problems, 'The comment and the label disagree'] };
	}
	return { problems, completeWith: move && NEXT_STEP[move.label] ? move.label : undefined };
}

try {
	const { problems, completeWith } = check();
	if (complete && problems.length > 0 && completeWith) {
		console.log(completion(completeWith, problems));
		process.exit(3);
	}
	if (problems.length > 0) {
		console.log(problems.join('\n'));
		process.exit(1);
	}
	console.log('hand-off ok');
} catch (error) {
	console.error(error.message);
	process.exit(2);
}
