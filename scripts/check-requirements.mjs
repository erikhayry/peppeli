#!/usr/bin/env node
// Checks the requirements ledger (`requirements.ledger`) against the @REQ-… tags in
// the tests (`requirements.testDirs`, files ending in `requirements.testSuffixes`).
//
// Ids: requirements are scoped to the issue that adds them, REQ-<issue>-<n>
// (REQ-98-1, REQ-98-2), so parallel tickets can't take the same id. A project that
// had sequential ids before keeps them up to `requirements.lastLegacyId` (REQ-001 …).
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { loadConfig, repoRoot } from '../lib/config.mjs';

const config = loadConfig();
if (config.requirements === false) {
	console.log('Requirements ledger turned off (requirements: false).');
	process.exit(0);
}
const { ledger, testDirs, testSuffixes, lastLegacyId: LAST_LEGACY_ID } = config.requirements;
const ID = /^REQ-(?:(\d{3})|([1-9]\d*)-([1-9]\d*))$/;
const TAG = /@REQ-\d+(?:-\d+)?/g;

const root = repoRoot();
const ledgerPath = join(root, ledger);
const errors = [];

if (!existsSync(ledgerPath)) {
	console.error(
		`No requirements ledger at ${ledger}. Create it (\`peppeli init\` writes a starter), set \`requirements.ledger\` to where it is, or turn the ledger off with \`"requirements": false\` in peppeli.config.json.`,
	);
	process.exit(1);
}

// --- Ledger ---------------------------------------------------------------
const requirements = new Map();
let current = null;
// Examples inside HTML comments and code blocks are not requirements.
let inComment = false;
let inFence = false;
for (const [index, line] of readFileSync(ledgerPath, 'utf8').split('\n').entries()) {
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
		const parts = id.match(ID);
		if (!parts) {
			errors.push(
				`${ledger}:${index + 1}: malformed id "${id}" (new ids are REQ-<issue>-<n>)`,
			);
		} else if (parts[1] && Number(parts[1]) > LAST_LEGACY_ID) {
			errors.push(
				`${ledger}:${index + 1}: ${id} takes a new sequential number; use REQ-<issue>-<n> instead`,
			);
		}
		if (requirements.has(id)) {
			errors.push(`${ledger}:${index + 1}: duplicate id ${id}`);
		}
		current = { id, title, status: null, gap: false };
		requirements.set(id, current);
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

// --- Tests ----------------------------------------------------------------
function e2eFiles(dir) {
	return readdirSync(dir).flatMap((name) => {
		const path = join(dir, name);
		if (statSync(path).isDirectory()) {
			return e2eFiles(path);
		}
		return testSuffixes.some((suffix) => name.endsWith(suffix)) ? [path] : [];
	});
}

const tagged = new Map(); // id -> [test locations]
for (const file of testDirs.flatMap((dir) => (existsSync(join(root, dir)) ? e2eFiles(join(root, dir)) : []))) {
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
const gaps = [];
for (const req of requirements.values()) {
	const tests = tagged.get(req.id) ?? [];
	if (req.gap && tests.length > 0) {
		errors.push(`${req.id}: marked as a gap but proven by ${tests.join(', ')}; remove "gap"`);
	} else if (req.gap) {
		gaps.push(req);
	} else if (tests.length === 0) {
		errors.push(
			`${req.id}: no test tags @${req.id} (tag one, or mark "Proven by: gap (#issue)")`,
		);
	}
}

console.log(
	`${requirements.size} requirements, ${requirements.size - gaps.length} proven, ${gaps.length} gaps`,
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
