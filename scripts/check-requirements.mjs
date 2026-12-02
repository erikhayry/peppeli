#!/usr/bin/env node
// Checks the requirements against the tests that prove them.
//
// Requirements live in two places:
// - Feature files (`requirements.featureSuffixes` under `requirements.testDirs`):
//   each scenario is one requirement and carries exactly one @REQ-… tag. A scenario
//   proves itself: the Gherkin runner turns it into a test.
// - The Markdown ledger (`requirements.ledger`), optional: `### REQ-… <title>`
//   entries, each proven by tests (files ending in `requirements.testSuffixes`)
//   that carry its id as a tag. Older projects keep it while they move its entries
//   to feature files.
//
// Ids: requirements are scoped to the issue that adds them, REQ-<issue>-<n>
// (REQ-98-1, REQ-98-2), so parallel tickets can't take the same id. A project that
// had sequential ids before keeps them up to `requirements.lastLegacyId` (REQ-001 …),
// also when it moves them to a feature file.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { loadConfig, repoRoot } from '../lib/config.mjs';

const config = loadConfig();
if (config.requirements === false) {
	console.log('Requirements turned off (requirements: false).');
	process.exit(0);
}
const {
	ledger,
	testDirs,
	testSuffixes,
	featureSuffixes,
	lastLegacyId: LAST_LEGACY_ID,
} = config.requirements;
const ID = /^REQ-(?:(\d{3})|([1-9]\d*)-([1-9]\d*))$/;
const TAG = /@REQ-\d+(?:-\d+)?/g;
// Tags that keep a Gherkin runner (playwright-bdd and others) from running a scenario.
const SKIP_TAGS = new Set(['@skip', '@fixme']);

const root = repoRoot();
const errors = [];
const requirements = new Map(); // id -> { id, title, where, gap, scenario }

/** Checks an id's form and adds the requirement; `where` is `file:line`. */
function addRequirement(id, title, where, extra = {}) {
	const parts = id.match(ID);
	if (!parts) {
		errors.push(`${where}: malformed id "${id}" (new ids are REQ-<issue>-<n>)`);
	} else if (parts[1] && Number(parts[1]) > LAST_LEGACY_ID) {
		errors.push(`${where}: ${id} takes a new sequential number; use REQ-<issue>-<n> instead`);
	}
	const existing = requirements.get(id);
	if (existing) {
		errors.push(`${where}: duplicate id ${id} (also at ${existing.where})`);
		return null;
	}
	const req = { id, title, where, gap: false, scenario: false, ...extra };
	requirements.set(id, req);
	return req;
}

/** Files under the test directories ending in one of `suffixes`; skips dependencies and dot-directories. */
function filesEndingIn(suffixes) {
	const walk = (dir) =>
		readdirSync(dir).flatMap((name) => {
			const path = join(dir, name);
			if (statSync(path).isDirectory()) {
				return name === 'node_modules' || name.startsWith('.') ? [] : walk(path);
			}
			return suffixes.some((suffix) => name.endsWith(suffix)) ? [path] : [];
		});
	return testDirs.flatMap((dir) => (existsSync(join(root, dir)) ? walk(join(root, dir)) : []));
}

// --- Markdown ledger (optional) -------------------------------------------
let ledgerCount = 0;
if (ledger && existsSync(join(root, ledger))) {
	let current = null;
	// Examples inside HTML comments and code blocks are not requirements.
	let inComment = false;
	let inFence = false;
	for (const [index, line] of readFileSync(join(root, ledger), 'utf8').split('\n').entries()) {
		if (/^\s*(```|~~~)/.test(line)) {
			inFence = !inFence;
			continue;
		}
		if (!inFence && (inComment || line.includes('<!--'))) {
			inComment = !line.includes('-->') || line.lastIndexOf('<!--') > line.lastIndexOf('-->');
			continue;
		}
		if (inFence) {
			continue;
		}
		const heading = line.match(/^### (\S+)\s+(.*)$/);
		if (heading) {
			const [, id, title] = heading;
			current = addRequirement(id, title, `${ledger}:${index + 1}`, { status: null });
			ledgerCount += 1;
			continue;
		}
		if (!current) {
			continue;
		}
		const status = line.match(/^- Status:\s*(\S+)/);
		if (status) {
			current.status = status[1];
		}
		if (/^- Proven by:\s*gap\b/.test(line)) {
			current.gap = true;
		}
	}
	for (const req of requirements.values()) {
		if (req.status !== 'active') {
			errors.push(`${req.id}: Status must be "active" (delete obsolete requirements instead)`);
		}
	}
}

// --- Feature files --------------------------------------------------------
// Line-based reading of English Gherkin: tag lines attach to the next keyword line.
const KEYWORD = /^(Feature|Rule|Background|Scenario Outline|Scenario Template|Scenario|Example|Examples|Scenarios):\s*(.*)$/;
let scenarioCount = 0;
for (const file of filesEndingIn(featureSuffixes)) {
	const path = relative(root, file);
	let pending = [];
	let featureTags = [];
	let ruleTags = [];
	let inDocString = false;
	for (const [index, raw] of readFileSync(file, 'utf8').split('\n').entries()) {
		const line = raw.trim();
		const where = `${path}:${index + 1}`;
		if (line.startsWith('"""') || line.startsWith('```')) {
			inDocString = !inDocString;
			continue;
		}
		if (inDocString || line === '' || line.startsWith('#')) {
			continue;
		}
		if (line.startsWith('@')) {
			// A tag line may end in a comment.
			const tags = line.replace(/\s#.*$/, '').split(/\s+/);
			pending.push(...tags.filter((tag) => tag.startsWith('@')));
			continue;
		}
		const keyword = line.match(KEYWORD);
		if (!keyword) {
			pending = [];
			continue;
		}
		const [, kind, title] = keyword;
		const tags = pending;
		pending = [];
		const ids = tags.filter((tag) => tag.startsWith('@REQ-'));
		if (['Feature', 'Rule', 'Examples', 'Scenarios'].includes(kind)) {
			if (ids.length > 0) {
				errors.push(`${where}: ${ids.join(' ')} on ${kind}; put each @REQ-… tag on its scenario`);
			}
			if (kind === 'Feature') {
				featureTags = tags;
				ruleTags = [];
			} else if (kind === 'Rule') {
				ruleTags = tags;
			}
			continue;
		}
		if (kind === 'Background') {
			continue;
		}
		scenarioCount += 1;
		if ([...featureTags, ...ruleTags, ...tags].some((tag) => SKIP_TAGS.has(tag))) {
			errors.push(`${where}: scenario "${title}" is skipped; skipped scenarios prove nothing (make it run or delete it)`);
		} else if (ids.length === 0) {
			errors.push(`${where}: scenario "${title}" has no @REQ-… tag`);
		} else if (ids.length > 1) {
			errors.push(`${where}: scenario "${title}" has ${ids.length} @REQ-… tags; one requirement per scenario`);
		} else {
			addRequirement(ids[0].slice(1), title, where, { scenario: true });
		}
	}
}

// --- Tests ----------------------------------------------------------------
const tagged = new Map(); // id -> [test locations]
for (const file of filesEndingIn(testSuffixes)) {
	const lines = readFileSync(file, 'utf8').split('\n');
	lines.forEach((line, index) => {
		const ids = line.match(TAG);
		if (!ids) {
			return;
		}
		const location = `${relative(root, file)}:${index + 1}`;
		// The tag may sit on its own line after `test(` (Prettier), so look back to the call.
		const call = lines
			.slice(Math.max(0, index - 3), index + 1)
			.reverse()
			.find((candidate) => /\btest(\.describe)?(\.\w+)?\(/.test(candidate));
		if (call && /\btest(\.describe)?\.(skip|fixme)\(/.test(call)) {
			errors.push(`${location}: skipped test is tagged; skipped tests don't prove a requirement`);
			return;
		}
		for (const tag of ids) {
			const id = tag.slice(1);
			if (!requirements.has(id)) {
				errors.push(`${location}: tags unknown requirement ${id}`);
			}
			tagged.set(id, [...(tagged.get(id) ?? []), location]);
		}
	});
}

// --- Coverage -------------------------------------------------------------
// A scenario is its own test; a ledger entry needs a tagged test.
const gaps = [];
for (const req of requirements.values()) {
	if (req.scenario) {
		continue;
	}
	const tests = tagged.get(req.id) ?? [];
	if (req.gap && tests.length > 0) {
		errors.push(`${req.id}: marked as a gap but proven by ${tests.join(', ')}; remove "gap"`);
	} else if (req.gap) {
		gaps.push(req);
	} else if (tests.length === 0) {
		errors.push(`${req.id}: no test tags @${req.id} (tag one, or mark "Proven by: gap (#issue)")`);
	}
}

const sources = [`${scenarioCount} scenarios`];
if (ledgerCount > 0) {
	sources.push(`${ledgerCount} in ${ledger}`);
}
console.log(
	`${requirements.size} requirements (${sources.join(', ')}), ${requirements.size - gaps.length} proven, ${gaps.length} gaps`,
);
for (const gap of gaps) {
	console.log(`  gap: ${gap.id} ${gap.title}`);
}

if (errors.length > 0) {
	console.error(`\n${errors.length} problem(s):`);
	for (const error of errors) {
		console.error(`  ${error}`);
	}
	process.exit(1);
}
