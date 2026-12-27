#!/usr/bin/env node
// Adds a local role run to the ledger, as the agents workflow does for a run on GitHub.
// /peppeli:run calls it when a role's subagent has ended.
//
//   peppeli record-run <issue> <skill> --since <ISO time>
//
// The subagent's transcript (Claude Code keeps it under ~/.claude/projects) gives the
// model, the tokens and the time from its first to its last message. The row goes to
// costs.csv on origin's `bookkeeping` branch, without touching the working tree.
//
// Does nothing while the config has no `modelTrial`. Exits 1, saying why, when the run
// couldn't be recorded; that never stops the pipeline.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig, repoRoot } from '../lib/config.mjs';
import { COST_COLUMNS, costOf, csvRow } from '../lib/ledger.mjs';
import { trialOf } from '../lib/roles.mjs';

const AGENTS = { plan: 'planner', test: 'tester', develop: 'developer', reviewer: 'reviewer', triage: 'triage' };
const BRANCH = 'bookkeeping';

const [issue, skill, flag, since] = process.argv.slice(2);
const start = Date.parse(since ?? '');
if (!/^\d+$/.test(issue ?? '') || !AGENTS[skill] || flag !== '--since' || Number.isNaN(start)) {
	console.error('usage: peppeli record-run <issue> <plan|test|develop|reviewer|triage> --since <ISO time>');
	process.exit(2);
}

const list = (dir) => {
	try {
		return readdirSync(dir);
	} catch {
		return [];
	}
};
const real = (path) => (existsSync(path) ? realpathSync(path) : path);

function readLines(file) {
	return readFileSync(file, 'utf8')
		.split('\n')
		.flatMap((line) => {
			try {
				return line ? [JSON.parse(line)] : [];
			} catch {
				return [];
			}
		});
}

/** The transcript of the newest subagent of this role, started on this issue since then. */
function transcript() {
	const root = real(repoRoot());
	const projects = join(process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude'), 'projects');
	const found = [];
	for (const project of list(projects)) {
		for (const session of list(join(projects, project))) {
			const dir = join(projects, project, session, 'subagents');
			for (const name of list(dir).filter((file) => file.endsWith('.meta.json'))) {
				const file = join(dir, name.replace(/\.meta\.json$/, '.jsonl'));
				if (!existsSync(file) || statSync(file).mtimeMs < start) {
					continue;
				}
				if (JSON.parse(readFileSync(join(dir, name), 'utf8')).agentType !== `peppeli:${AGENTS[skill]}`) {
					continue;
				}
				const lines = readLines(file).filter((line) => line.timestamp);
				const prompt = lines.find((line) => line.type === 'user');
				const content = prompt?.message?.content;
				const text = typeof content === 'string' ? content : (content?.[0]?.text ?? '');
				const cwd = real(prompt?.cwd ?? '');
				if (
					new RegExp(`^Issue: ${issue}\\b`).test(text) &&
					(cwd === root || cwd.startsWith(`${root}/`)) &&
					Date.parse(lines[0].timestamp) >= start
				) {
					found.push(lines);
				}
			}
		}
	}
	return found.sort((a, b) => a[0].timestamp.localeCompare(b[0].timestamp)).at(-1);
}

function rowOf(lines) {
	// A message is written once per content block, each time with the usage so far.
	const messages = new Map();
	for (const { type, message } of lines) {
		if (type === 'assistant' && message?.usage && message.model !== '<synthetic>') {
			messages.set(message.id, message);
		}
	}
	const all = [...messages.values()];
	if (all.length === 0) {
		throw new Error(`the ${AGENTS[skill]}'s transcript has no messages`);
	}
	const sum = (key) => all.reduce((total, { usage }) => total + (usage[key] ?? 0), 0);
	const costs = all.map(({ model, usage }) => costOf(model, usage));
	const models = [...new Set(all.map(({ model }) => model))].join('+');
	const trial = trialOf(loadConfig(), issue);
	return csvRow(COST_COLUMNS, {
		date: new Date().toISOString().slice(0, 10),
		issue,
		skill,
		target: issue,
		model: models,
		turns: all.length,
		input_tokens: sum('input_tokens'),
		output_tokens: sum('output_tokens'),
		cache_read_tokens: sum('cache_read_input_tokens'),
		cache_write_tokens: sum('cache_creation_input_tokens'),
		cost_usd: costs.includes(null) ? '' : costs.reduce((a, b) => a + b, 0).toFixed(4),
		duration_s: Math.round((Date.parse(lines.at(-1).timestamp) - Date.parse(lines[0].timestamp)) / 1000),
		conclusion: 'success',
		where: 'local',
		// Only when the session did start the role on that model.
		trial: trial?.role === skill && models.includes(trial.model) ? trial.model : '',
	});
}

/** Adds a row to costs.csv on origin's bookkeeping branch, in a commit made aside. */
function append(row) {
	const aside = mkdtempSync(join(tmpdir(), 'peppeli-'));
	const git = (args, input) =>
		execFileSync('git', args, {
			cwd: repoRoot(),
			encoding: 'utf8',
			input,
			stdio: ['pipe', 'pipe', 'pipe'],
			maxBuffer: 64 * 1024 * 1024,
			env: { ...process.env, GIT_INDEX_FILE: join(aside, 'index') },
		});
	try {
		for (let attempt = 1; ; attempt += 1) {
			let parent = '';
			let rows = '';
			if (git(['ls-remote', '--heads', 'origin', `refs/heads/${BRANCH}`]).trim()) {
				git(['fetch', '--quiet', 'origin', BRANCH]);
				parent = git(['rev-parse', 'FETCH_HEAD']).trim();
				rows = git(['show', `${parent}:costs.csv`]).trim().split('\n').slice(1).join('\n');
			}
			git(parent ? ['read-tree', parent] : ['read-tree', '--empty']);
			const add = (path, text) =>
				git(['update-index', '--add', '--cacheinfo', `100644,${git(['hash-object', '-w', '--stdin'], text).trim()},${path}`]);
			add('costs.csv', `${[COST_COLUMNS.join(','), rows, row].filter(Boolean).join('\n')}\n`);
			if (!parent && existsSync(join(repoRoot(), 'vercel.json'))) {
				add('vercel.json', '{ "git": { "deploymentEnabled": false } }\n'); // no Vercel deploys of this branch
			}
			const tree = git(['write-tree']).trim();
			const message = `Bookkeeping: ${issue},${skill},local`;
			const commit = git(['commit-tree', tree, ...(parent ? ['-p', parent] : []), '-m', message]).trim();
			try {
				// The project's pre-push checks are about code; this branch has none.
				git(['push', '--quiet', '--no-verify', 'origin', `${commit}:refs/heads/${BRANCH}`]);
				return;
			} catch (error) {
				// A run on GitHub may have pushed its row in between.
				if (attempt === 3) {
					throw error;
				}
			}
		}
	} finally {
		rmSync(aside, { recursive: true, force: true });
	}
}

try {
	if (loadConfig().modelTrial.roles.length === 0) {
		console.log('No modelTrial in the config; the run is not recorded.');
		process.exit(0);
	}
	const lines = transcript();
	if (!lines) {
		throw new Error(`no transcript of a peppeli:${AGENTS[skill]} agent on issue ${issue} since ${since}`);
	}
	const row = rowOf(lines);
	append(row);
	console.log(`recorded: ${row}`);
} catch (error) {
	console.error(`Run not recorded: ${String(error.stderr || error.message).trim()}`);
	process.exit(1);
}
