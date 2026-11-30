// The changelog is one file per issue in the changelog directory (`changelog.dir`),
// so two open PRs never edit the same lines (a shared CHANGELOG.md conflicts on
// almost every merge).
//
//   peppeli changelog          print the changelog as Markdown
//   peppeli changelog check    fail on a badly named or malformed entry
//
// An entry is <dir>/<issue>.<feature|fix|chore>.md and holds one user-facing
// sentence on a single line. A README.md in the directory is ignored.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadConfig, repoRoot } from '../lib/config.mjs';

const config = loadConfig();
if (config.changelog === false) {
	console.log('Changelog turned off (changelog: false).');
	process.exit(0);
}
const DIR = join(repoRoot(), config.changelog.dir) + '/';
const ISSUE_URL = issueUrl();

/** https://github.com/<owner>/<repo>/issues/, from GH_REPO or the origin remote. */
function issueUrl() {
	let repo = process.env.GH_REPO ?? '';
	if (!repo) {
		try {
			const remote = execFileSync('git', ['remote', 'get-url', 'origin'], { encoding: 'utf8' });
			repo = /github\.com[:/](.+?)(?:\.git)?\s*$/.exec(remote)?.[1] ?? '';
		} catch {
			// No remote: links are left out.
		}
	}
	return repo ? `https://github.com/${repo}/issues/` : '';
}
const SECTIONS = [
	['feature', 'Features'],
	['fix', 'Fixes'],
	['chore', 'Chores'],
];
const NAME = new RegExp(`^(\\d+)\\.(${SECTIONS.map(([type]) => type).join('|')})\\.md$`);
const IGNORED = new Set(['README.md']);

function readEntries() {
	const entries = [];
	const problems = [];
	for (const file of existsSync(DIR) ? readdirSync(DIR).sort() : []) {
		if (IGNORED.has(file)) {
			continue;
		}
		const match = NAME.exec(file);
		if (!match) {
			problems.push(`${file}: name must be <issue>.<feature|fix|chore>.md`);
			continue;
		}
		const lines = readFileSync(DIR + file, 'utf8')
			.trim()
			.split('\n');
		const [text] = lines;
		if (lines.length !== 1 || text === '') {
			problems.push(`${file}: must hold exactly one line, the release note`);
			continue;
		}
		if (/^[-#*]/.test(text)) {
			problems.push(`${file}: write the sentence only, without a list marker or heading`);
			continue;
		}
		entries.push({ issue: Number(match[1]), type: match[2], text });
	}
	return { entries, problems };
}

function render(entries) {
	const out = ['# Changelog', '', '## Unreleased'];
	for (const [type, heading] of SECTIONS) {
		// Issue numbers grow over time, so the highest number is the newest entry.
		const section = entries.filter((e) => e.type === type).sort((a, b) => b.issue - a.issue);
		if (section.length === 0) {
			continue;
		}
		out.push('', `### ${heading}`, '');
		for (const e of section) {
			out.push(ISSUE_URL ? `- ${e.text} ([#${e.issue}](${ISSUE_URL}${e.issue}))` : `- ${e.text} (#${e.issue})`);
		}
	}
	return out.join('\n');
}

const { entries, problems } = readEntries();
if (problems.length > 0) {
	console.error(problems.map((p) => `${config.changelog.dir}/${p}`).join('\n'));
	process.exit(1);
}
if (process.argv[2] === 'check') {
	console.log(`changelog ok (${entries.length} entries)`);
} else {
	console.log(render(entries));
}
