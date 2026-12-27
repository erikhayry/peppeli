// Fails when a commit made by an agent changes files that agent may not.
//
//   peppeli check-agent-commits <git range>     e.g. origin/main...HEAD
//
// An agent's commit is one by claude[bot], or one with a `Role: <skill>` line in its
// message (local agents commit as the human). No agent changes the files that define
// what agents may do: workflows, skills, subagents, settings, and peppeli.config.json
// (it holds the commands agent jobs run and the tools they get). A human applies those
// (protocol, "Workflow and agent files"). On top of that each role keeps to its files:
//
//   test                      feature files, tests, `testFiles`, the Markdown ledger
//   develop                   anything but feature files
//   tech-lead                 anything (it edits wording, lessons and reports)
//   plan, reviewer, triage    nothing
//
// With `gates` on, a claude[bot] commit without a role fails too. Merge commits are
// skipped: they bring in what others wrote.
//
// This goes by what a commit says about itself, so it catches a mistake, not an agent
// that sets out to hide one: the human reviewing the PR's diff is still the real gate.
import { execFileSync } from 'node:child_process';
import { loadConfig } from '../lib/config.mjs';
import { isFeature, isTest } from '../lib/files.mjs';
import { SKILLS } from '../lib/roles.mjs';

const PROTECTED = /^(\.github\/|\.claude\/|peppeli\.config\.json$)/;
const config = loadConfig();

/** role → whether it may change a path, and what to say when it may not. */
const RULES = {
	test: [(path) => isTest(config, path) || path === config.requirements?.ledger, 'only test and feature files'],
	develop: [(path) => !isFeature(config, path), 'no feature files'],
	'tech-lead': [() => true, ''],
};
const NOTHING = [() => false, 'nothing'];

if (!process.argv[2]) {
	console.error('usage: peppeli check-agent-commits <git range>');
	process.exit(2);
}
// `git log a...b` also lists what only the base has; only the branch's own commits count.
const range = process.argv[2].replace('...', '..');
let log;
try {
	// NUL between fields, and a record mark no message or path can hold.
	log = execFileSync(
		'git',
		['-c', 'core.quotePath=false', 'log', '--no-merges', '--no-renames', '--name-only', '--format=%x01%h%x00%an%x00%B%x00', range],
		{ encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 1 << 28 },
	);
} catch {
	console.error(`Could not read ${range}; nothing checked.`);
	process.exit(0);
}

const problems = [];
for (const record of log.split('\x01').slice(1)) {
	const [hash, author, message, names] = record.split('\0');
	const role = [...message.matchAll(/^Role:[ \t]*(\S+)[ \t]*$/gm)].at(-1)?.[1];
	if (author !== 'claude[bot]' && !role) {
		continue;
	}
	const commit = `${hash} ${message.split('\n')[0]}`;
	const files = names.split('\n').filter(Boolean);
	const report = (bad, rule) => {
		if (bad.length > 0) {
			problems.push(`${commit}\n  ${rule}: ${bad.slice(0, 5).join(', ')}${bad.length > 5 ? `, and ${bad.length - 5} more` : ''}`);
		}
	};
	report(
		files.filter((path) => PROTECTED.test(path)),
		'agents must not change .github/, .claude/ or peppeli.config.json (a human applies those changes)',
	);
	if (role && !SKILLS.includes(role)) {
		problems.push(`${commit}\n  unknown role "${role}" (one of ${SKILLS.join(', ')})`);
	} else if (role) {
		const [allows, may] = RULES[role] ?? NOTHING;
		report(files.filter((path) => !PROTECTED.test(path) && !allows(path)), `${role} may change ${may}`);
	} else if (config.gates) {
		problems.push(`${commit}\n  an agent's commit needs a "Role: <skill>" line in its message`);
	}
}
if (problems.length > 0) {
	console.error(problems.join('\n'));
	process.exit(1);
}
console.log('Agent commits change only what their role may.');
