// Holds an issue on GitHub to the format (`gates` in the config): run by agents.yml
// when an issue is opened or edited, and before the tester starts.
//
//   issue-gate.mjs <n>     exits 1 when the issue fails, 2 when GitHub or the config
//                          couldn't be read, 0 otherwise
//
// A failing issue gets one comment saying what is missing (updated, not repeated) and
// loses its status:* label, so no agent starts on it. Left alone: a closed issue, an
// idea (status:idea: the planner is about to write the goal and scenarios) and a
// blocked one.
import { loadConfig } from '../lib/config.mjs';
import { checkBody, gh, labelNames, readComments, readIssue } from '../lib/issue.mjs';

const MARKER = '<!-- issue-check -->';
const n = process.argv[2];
if (!/^\d+$/.test(n ?? '')) {
	console.error('usage: issue-gate.mjs <n>');
	process.exit(2);
}
// Anything thrown is an error, not a failing issue.
process.on('uncaughtException', (error) => {
	console.error(error.message);
	process.exit(2);
});
const config = loadConfig();
if (!config.gates) {
	console.log('Gates are off (gates: false).');
	process.exit(0);
}

const issue = readIssue(n);
const labels = labelNames(issue);
if (issue.state === 'closed' || labels.includes('status:idea') || labels.includes('status:blocked')) {
	console.log(`Issue #${n} is closed, an idea or blocked; not checked.`);
	process.exit(0);
}
const problems = checkBody(issue.body);
const existing = readComments(n).find((c) => c.user?.login === 'github-actions[bot]' && c.body.startsWith(MARKER));

function say(text) {
	const body = `${MARKER}\n${text}`;
	if (!existing) {
		gh('issue', 'comment', n, '--body', body);
	} else if (existing.body !== body) {
		gh('api', '-X', 'PATCH', `repos/{owner}/{repo}/issues/comments/${existing.id}`, '-f', `body=${body}`);
	}
}

if (problems.length === 0) {
	if (existing) {
		say('### Pipeline: the issue has a goal and a definition of done\n\nDo next: nothing');
	}
	console.log('issue ok');
	process.exit(0);
}
for (const label of labels.filter((name) => name.startsWith('status:'))) {
	gh('issue', 'edit', n, '--remove-label', label);
}
say(`### Pipeline: this issue isn't ready

Do next: edit the issue, or add \`status:idea\` and the planner writes this with you.

${problems.map((problem) => `- ${problem}`).join('\n')}

An issue has \`## Goal\` (one sentence) and \`## Done when\` (Given/When/Then scenarios, or why no scenario fits and a list of checks that each end in "Verified by: …"). It gets no \`status:*\` label until then.`);
console.log(problems.join('\n'));
process.exit(1);
