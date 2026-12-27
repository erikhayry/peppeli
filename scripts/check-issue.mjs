// Checks that an issue has a goal and a definition of done (lib/issue.mjs).
//
//   peppeli check-issue <n>             the issue on GitHub
//   peppeli check-issue --body <file>   a body, before the issue exists
//   peppeli check-issue --pr            the current branch, issue-<n>-<slug>: its issue
//                                       was approved, and a test carries the tag of
//                                       every scenario the issue promises
//
// Prints one line per problem. Exits 0 when there is none, 1 when there is one, and 2
// when it couldn't check. A branch that names no issue passes --pr: `ledger-<pr>`,
// dependency updates and a human's own branches have no issue to check.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { loadConfig, repoRoot } from '../lib/config.mjs';
import { isTest } from '../lib/files.mjs';
import { checkBody, issueOfBranch, issueProblems, promisedIds, readIssue } from '../lib/issue.mjs';

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', cwd: repoRoot(), maxBuffer: 1 << 28 });

/** Every line at HEAD that holds a requirement tag, as `HEAD:<path>:<line>`. */
function taggedLines() {
	try {
		return git('-c', 'core.quotePath=false', 'grep', '-I', '-E', '@REQ-[0-9]+', 'HEAD', '--').split('\n');
	} catch (error) {
		if (error.status === 1) {
			return []; // no match
		}
		throw error;
	}
}

function checkPr() {
	// CI checks out a detached commit; GitHub names the branch in GITHUB_HEAD_REF.
	const branch = process.env.GITHUB_HEAD_REF || git('branch', '--show-current').trim();
	const n = issueOfBranch(branch);
	if (!n) {
		console.log(`Branch "${branch}" names no issue (issue-<n>-<slug>); nothing to check.`);
		return [];
	}
	const { body } = readIssue(n);
	const problems = issueProblems(n, body);
	const config = loadConfig();
	if (config.requirements !== false) {
		const tags = new Set();
		for (const line of taggedLines()) {
			const [, path, text] = /^HEAD:([^:]*):(.*)$/.exec(line) ?? [];
			if (path && isTest(config, path)) {
				for (const tag of text.match(/@REQ-\d+(?:-\d+)?/g) ?? []) {
					tags.add(tag.slice(1));
				}
			}
		}
		problems.push(...promisedIds(body, n).filter((id) => !tags.has(id)).map((id) => `${id} has no test`));
	}
	return problems;
}

const [mode, file] = process.argv.slice(2);
try {
	let problems;
	if (mode === '--pr') {
		problems = checkPr();
	} else if (mode === '--body' && file) {
		problems = checkBody(readFileSync(file, 'utf8'));
	} else if (/^\d+$/.test(mode ?? '')) {
		problems = checkBody(readIssue(mode).body);
	} else {
		console.error('usage: peppeli check-issue <n> | --body <file> | --pr');
		process.exit(2);
	}
	if (problems.length > 0) {
		console.log(problems.join('\n'));
		process.exit(1);
	}
	console.log('issue ok');
} catch (error) {
	console.error(error.message);
	process.exit(2);
}
