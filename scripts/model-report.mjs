#!/usr/bin/env node
// Which model suits each role: compares the merged issues of a model trial (`modelTrial`
// in the config), per role and per model that did the role's work.
//
//   peppeli model-report [--all] [--costs <costs.csv> --trust <trust.csv>]
//
// Reads the ledger from origin's `bookkeeping` branch unless files are given. An issue
// counts once under every role that ran on it. Its time and cost are those of the whole
// issue, since a weak tester shows in the developer's runs. Only issues with a trial run
// count, so a role's usual model is judged on the same period: the issues on which
// another role was tried. --all takes every merged issue.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { COST_COLUMNS, TRUST_COLUMNS, readRows } from '../lib/ledger.mjs';
import { SKILLS } from '../lib/roles.mjs';

const args = process.argv.slice(2);
const option = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const files = [option('--costs'), option('--trust')];
if (files.filter(Boolean).length === 1 || (args.length > 0 && !args[0].startsWith('--'))) {
	console.error('usage: peppeli model-report [--all] [--costs <costs.csv> --trust <trust.csv>]');
	process.exit(2);
}

function ledger() {
	if (files[0]) {
		return files.map((file) => readFileSync(file, 'utf8'));
	}
	const git = (...a) =>
		execFileSync('git', a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 });
	git('fetch', '--quiet', 'origin', 'bookkeeping');
	return ['costs.csv', 'trust.csv'].map((file) => {
		try {
			return git('show', `FETCH_HEAD:${file}`);
		} catch {
			return ''; // no row of that kind yet
		}
	});
}

function median(numbers) {
	const sorted = [...numbers].sort((a, b) => a - b);
	const middle = Math.floor(sorted.length / 2);
	return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}
const show = (numbers, format) => (numbers.length > 0 ? format(median(numbers)) : 'n/a');
const sum = (rows, key) => rows.reduce((total, row) => total + (Number(row[key]) || 0), 0);
const minutes = (seconds) => `${Math.round(seconds / 60)} min`;

/** The model that did a role's work on an issue: the trial's, else the one that ran longest. */
function modelOf(runs) {
	const time = new Map();
	const tried = runs.filter((run) => run.trial && run.model);
	for (const run of tried.length > 0 ? tried : runs.filter((r) => r.model)) {
		const model = run.model.split('+')[0]; // the run's own model comes first
		time.set(model, (time.get(model) ?? 0) + (Number(run.duration_s) || 0));
	}
	return [...time].sort((a, b) => b[1] - a[1])[0]?.[0];
}

function issues(costs, trust, all) {
	const merged = new Map(trust.filter((row) => row.kind === 'pr').map((row) => [row.issue, row]));
	return [...merged]
		.map(([issue, pr]) => ({ issue, pr, runs: costs.filter((row) => row.issue === issue) }))
		.filter((entry) => entry.runs.length > 0 && (all || entry.runs.some((run) => run.trial)))
		.map(({ issue, pr, runs: own }) => {
			const verdicts = trust.filter((row) => row.kind === 'verdict' && row.issue === issue);
			return {
				models: new Map(SKILLS.map((skill) => [skill, modelOf(own.filter((run) => run.skill === skill))])),
				seconds: sum(own, 'duration_s'),
				// Tokens without a cost: a model record-run.mjs has no price for.
				cost: own.some((run) => !run.cost_usd && Number(run.output_tokens)) ? null : sum(own, 'cost_usd'),
				approved: verdicts.length > 0 ? verdicts.every((row) => row.verdict === 'approved') : null,
				returns: pr.dev_returns ? Number(pr.dev_returns) : null,
			};
		});
}

function report([costs, trust], all) {
	const merged = issues(readRows(COST_COLUMNS, costs), readRows(TRUST_COLUMNS, trust), all);
	if (merged.length === 0) {
		return `# Models per role\n\nNo merged issues${all ? '' : ' with a model trial'} in the ledger yet.`;
	}
	const known = (list, key) => list.map((issue) => issue[key]).filter((value) => value !== null);
	const out = [
		'# Models per role',
		'',
		`${merged.length} merged issues${all ? '' : ' with a model trial'}. Medians of the whole issue, all roles together, for the issues where that model did the role's work. Active time is agents running: no waiting for you or for CI. Cost is at API prices.`,
		'',
	];
	for (const skill of SKILLS) {
		const models = [...new Set(merged.map((issue) => issue.models.get(skill)).filter(Boolean))].sort();
		if (models.length === 0) {
			continue;
		}
		out.push(
			`## ${skill}`,
			'',
			'| Model | Issues | Active time to merge | Cost | Approved, no changes asked | Back to the developer |',
			'| --- | ---: | ---: | ---: | ---: | ---: |',
			...models.map((model) => {
				const mine = merged.filter((issue) => issue.models.get(skill) === model);
				const verdicts = known(mine, 'approved');
				const yes = verdicts.filter(Boolean).length;
				return `| ${[
					model,
					mine.length,
					show(known(mine, 'seconds'), minutes),
					show(known(mine, 'cost'), (value) => `$${value.toFixed(2)}`),
					verdicts.length > 0 ? `${Math.round((100 * yes) / verdicts.length)} % (${yes} of ${verdicts.length})` : 'n/a',
					show(known(mine, 'returns'), String),
				].join(' | ')} |`;
			}),
			'',
		);
	}
	return out.join('\n').trimEnd();
}

try {
	console.log(report(ledger(), args.includes('--all')));
} catch (error) {
	console.error(`The ledger couldn't be read: ${String(error.stderr || error.message).trim()}`);
	process.exit(1);
}
