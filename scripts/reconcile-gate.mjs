// Decides whether a merged pipeline PR needs the tech lead's reconcile
// (erikhayry/tusch#601), so the route job starts an agent only when there is
// something to reconcile. Prints the reason; exits 0 to run reconcile, 1 to skip.
//
// Run reconcile when:
//   - the project still has a Markdown ledger: its entries are prose that no test
//     checks, so a PR can make one untrue without failing CI;
//   - a human commented on the PR or reviewed it with a comment: a possible review
//     lesson;
//   - triage marked a change on the issue "Missed by review: yes".
// Otherwise the requirements are scenarios that CI ran on the PR, and the weekly
// audit checks their wording, so there is nothing for reconcile to do. Every past
// requirement fix reconcile made in Tusch was to its ledger.
//
// If GitHub can't be read, it runs reconcile rather than skip one that was needed.
//
// Usage: node scripts/reconcile-gate.mjs <pr>   (GH_REPO=owner/repo)
import { execFileSync } from 'node:child_process';
import { loadConfig } from '../lib/config.mjs';

const pr = process.argv[2];
const repo = process.env.GH_REPO;
if (!/^\d+$/.test(pr ?? '') || !repo) {
	console.error('usage: GH_REPO=owner/repo reconcile-gate.mjs <pr>');
	process.exit(2);
}

const gh = (...args) => execFileSync('gh', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
// Every page, as one list.
const list = (path) => JSON.parse(gh('api', '--paginate', '--slurp', `${path}?per_page=100`)).flat();
const exists = (path) => {
	try {
		gh('api', '--silent', path);
		return true;
	} catch {
		return false;
	}
};
const human = (item) => item.user?.type !== 'Bot';

function reason() {
	const ledger = loadConfig().requirements?.ledger;
	if (ledger && exists(`repos/${repo}/contents/${ledger}`)) {
		return `the project has a Markdown ledger (${ledger})`;
	}
	const commented =
		list(`repos/${repo}/issues/${pr}/comments`).some(human) ||
		list(`repos/${repo}/pulls/${pr}/comments`).some(human) ||
		list(`repos/${repo}/pulls/${pr}/reviews`).some((review) => human(review) && review.body?.trim());
	if (commented) {
		return 'a human commented on the PR';
	}
	const ref = JSON.parse(gh('api', `repos/${repo}/pulls/${pr}`)).head?.ref ?? '';
	const issue = /^issue-(\d+)-/.exec(ref)?.[1];
	if (issue && list(`repos/${repo}/issues/${issue}/comments`).some((c) => /missed by review:\W*yes/i.test(c.body ?? ''))) {
		return `triage marked a change on #${issue} "Missed by review: yes"`;
	}
	return '';
}

let why;
try {
	why = reason();
} catch (error) {
	why = `GitHub couldn't be read (${String(error.message).split('\n')[0]})`;
}
if (why) {
	console.log(`Reconcile #${pr}: ${why}.`);
	process.exit(0);
}
console.log(`Reconcile #${pr} skipped: no ledger, no human comments and no review misses.`);
process.exit(1);
