#!/usr/bin/env node
// Where an issue's time goes: how long it sat in each `status:*` label, how often it
// came back to one, and how much of that an agent was running. No AI, and nothing new
// to record: GitHub keeps every label change in the issue's timeline, and costs.csv has
// each agent run's duration.
//
//   node scripts/lifecycle.mjs issue <timeline> [costs.csv] [issue]
//       "Time so far" for one issue, as Markdown (the Cost so far comment)
//   node scripts/lifecycle.mjs summary <dir> [costs.csv]
//       every issue in <dir> (one timeline file each, named <issue>.json), as Markdown
//   node scripts/lifecycle.mjs ci <runs.json> [jobs dir]
//       CI's queue and run time, and the time per job, as Markdown
//
// A timeline file is the issue's timeline events, as a JSON array or one event per
// line (`gh api repos/<repo>/issues/<n>/timeline --paginate --jq '.[]'`). <runs.json>
// is `gh run list --json attempt,conclusion,startedAt,updatedAt`, and the jobs dir holds
// `gh run view <id> --json attempt,createdAt,jobs` files. NOW (ISO) replaces the
// clock, for the checks. Missing data prints less, never fails: this is bookkeeping.
import { readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';

const STATUS = 'status:';

/** Who an issue waits for in each state (plugin/protocol.md, "State"). */
const WAITS_FOR = {
	'status:idea': 'agent',
	'status:needs-approval': 'you',
	'status:approved': 'agent',
	'status:needs-tests': 'agent',
	'status:needs-dev': 'agent',
	'status:needs-review': 'agent',
	'status:reviewed': 'pipeline',
	'status:needs-human': 'you',
	'status:blocked': 'you',
	queued: 'pipeline',
};
const ORDER = Object.keys(WAITS_FOR);

/** The state whose time an agent run of each skill is part of. */
const SKILL_STATES = {
	plan: ['status:idea', 'status:needs-approval'],
	test: ['status:approved', 'status:needs-tests'],
	develop: ['status:needs-dev'],
	reviewer: ['status:needs-review'],
	triage: ['status:needs-human', 'status:reviewed'],
};

const now = () => new Date(process.env.NOW || Date.now()).getTime();

function parseJson(text) {
	try {
		const parsed = JSON.parse(text);
		return Array.isArray(parsed) ? parsed.flat() : [parsed];
	} catch {
		return text.split('\n').flatMap((line) => {
			try {
				return line.trim() ? [JSON.parse(line)] : [];
			} catch {
				return [];
			}
		});
	}
}

function read(file) {
	try {
		return readFileSync(file, 'utf8');
	} catch {
		return '';
	}
}

/**
 * Seconds and visits per state for one issue's timeline events. A state that is still
 * on the issue runs until it closed, or until now while it is open.
 */
function stages(events) {
	const open = new Map();
	const result = new Map();
	const add = (label, from, to) => {
		const entry = result.get(label) ?? { seconds: 0, visits: 0 };
		entry.seconds += Math.max(0, (to - from) / 1000);
		entry.visits += 1;
		result.set(label, entry);
	};
	let first;
	let closed;
	for (const event of events) {
		const at = new Date(event.created_at).getTime();
		const label = event.label?.name ?? '';
		const tracked = label.startsWith(STATUS) || label === 'queued';
		if (event.event === 'labeled' && tracked) {
			first ??= at;
			closed = undefined;
			open.set(label, at);
		} else if (event.event === 'unlabeled' && open.has(label)) {
			add(label, open.get(label), at);
			open.delete(label);
		} else if (event.event === 'closed') {
			closed = at;
			for (const [name, from] of open) {
				add(name, from, at);
			}
			open.clear();
		} else if (event.event === 'reopened') {
			closed = undefined;
		}
	}
	const current = [...open.keys()];
	for (const [name, from] of open) {
		add(name, from, now());
	}
	const end = closed ?? now();
	return { result, current, total: first === undefined ? 0 : (end - first) / 1000, closed };
}

/** Seconds of agent runs per state for one issue, from costs.csv. */
function agentSeconds(csv, issue) {
	const [head, ...lines] = csv.split('\n').filter(Boolean);
	const seconds = new Map();
	if (!head || !issue) {
		return seconds;
	}
	const columns = head.split(',');
	const at = (name) => columns.indexOf(name);
	for (const line of lines) {
		const cells = line.split(',');
		if (cells[at('issue')] !== String(issue)) {
			continue;
		}
		const state = SKILL_STATES[cells[at('skill')]]?.[0];
		if (state) {
			seconds.set(state, (seconds.get(state) ?? 0) + (Number(cells[at('duration_s')]) || 0));
		}
	}
	return seconds;
}

/** Agent seconds for a state: the runs of its skill count under the skill's first state. */
function agentFor(agent, label) {
	const states = Object.values(SKILL_STATES).find((list) => list.includes(label));
	return states && states[0] === label ? (agent.get(label) ?? 0) : 0;
}

function duration(seconds) {
	if (seconds < 90) {
		return `${Math.round(seconds)} s`;
	}
	if (seconds < 90 * 60) {
		return `${Math.round(seconds / 60)} min`;
	}
	if (seconds < 48 * 3600) {
		return `${(seconds / 3600).toFixed(1)} h`;
	}
	return `${(seconds / 86400).toFixed(1)} d`;
}

function median(numbers) {
	const sorted = [...numbers].sort((a, b) => a - b);
	if (sorted.length === 0) {
		return 0;
	}
	const middle = Math.floor(sorted.length / 2);
	return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function percentile(numbers, share) {
	const sorted = [...numbers].sort((a, b) => a - b);
	return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))] ?? 0;
}

function markdownTable(headers, rows) {
	const line = (cells) => `| ${cells.join(' | ')} |`;
	return [line(headers), line(headers.map(() => '---')), ...rows.map(line), ''].join('\n');
}

const byOrder = (a, b) => {
	const [x, y] = [ORDER.indexOf(a), ORDER.indexOf(b)];
	return (x === -1 ? ORDER.length : x) - (y === -1 ? ORDER.length : y);
};

function issueReport(timelineFile, costsFile, issue) {
	const { result, current, total } = stages(parseJson(read(timelineFile)));
	if (result.size === 0) {
		return '';
	}
	const agent = costsFile ? agentSeconds(read(costsFile), issue) : new Map();
	const rows = [...result.keys()].sort(byOrder).map((label) => {
		const { seconds, visits } = result.get(label);
		const ran = agentFor(agent, label);
		return [
			`\`${label}\`${current.includes(label) ? ' (now)' : ''}`,
			WAITS_FOR[label] ?? '',
			visits,
			duration(seconds),
			ran ? duration(ran) : '',
		];
	});
	return [
		'### Time so far',
		'',
		`${duration(total)} since the first status label. "Agent runs" is how much of a stage an agent was working; the rest is queueing and waiting.`,
		'',
		markdownTable(['Stage', 'Waits for', 'Visits', 'Time', 'Agent runs'], rows),
	].join('\n');
}

function summaryReport(dir, costsFile) {
	let files = [];
	try {
		files = readdirSync(dir).filter((name) => name.endsWith('.json'));
	} catch {
		// No timelines were gathered.
	}
	const csv = costsFile ? read(costsFile) : '';
	const perState = new Map();
	const waits = { you: [], agent: [], pipeline: [] };
	const lifetimes = [];
	for (const name of files) {
		const issue = basename(name, '.json');
		const { result, total, closed } = stages(parseJson(read(join(dir, name))));
		if (result.size === 0 || closed === undefined) {
			continue;
		}
		lifetimes.push(total);
		const agent = agentSeconds(csv, issue);
		const sums = { you: 0, agent: 0, pipeline: 0 };
		for (const [label, { seconds, visits }] of result) {
			const entry = perState.get(label) ?? { seconds: [], visits: [], agent: [] };
			entry.seconds.push(seconds);
			entry.visits.push(visits);
			entry.agent.push(agentFor(agent, label));
			perState.set(label, entry);
			sums[WAITS_FOR[label] ?? 'pipeline'] += seconds;
		}
		for (const who of Object.keys(waits)) {
			waits[who].push(sums[who]);
		}
	}
	if (lifetimes.length === 0) {
		return '# Issue lifecycle\n\nNo closed pipeline issues in the period.\n';
	}
	const all = Object.values(waits).reduce((sum, list) => sum + list.reduce((a, b) => a + b, 0), 0);
	const share = (list) => `${Math.round((100 * list.reduce((a, b) => a + b, 0)) / (all || 1))} %`;
	const whoRows = [
		['You (approval, a PR that needs you, a block)', waits.you],
		['Agents (queueing and working)', waits.agent],
		['The pipeline (CI, the approver, the WIP queue)', waits.pipeline],
	].map(([title, list]) => [title, duration(median(list)), share(list)]);
	const stateRows = [...perState.keys()].sort(byOrder).map((label) => {
		const { seconds, visits, agent } = perState.get(label);
		const ran = agent.filter((value) => value > 0);
		return [
			`\`${label}\``,
			seconds.length,
			duration(median(seconds)),
			duration(percentile(seconds, 0.9)),
			(visits.reduce((a, b) => a + b, 0) / visits.length).toFixed(2),
			ran.length ? duration(median(ran)) : '',
		];
	});
	return [
		'# Issue lifecycle',
		'',
		`${lifetimes.length} closed pipeline issues. From the first status label to closing: median ${duration(median(lifetimes))}, 9 in 10 within ${duration(percentile(lifetimes, 0.9))}.`,
		'',
		'## Who an issue waits for',
		'',
		markdownTable(['Waiting for', 'Median per issue', 'Share of all time'], whoRows),
		'## Time per stage',
		'',
		'Visits above 1 are bounces. "Agent runs" is the median time agents ran in that stage; the rest of the stage is queueing and waiting.',
		'',
		markdownTable(
			['Stage', 'Issues', 'Median', '9 in 10 within', 'Visits per issue', 'Agent runs'],
			stateRows,
		),
	].join('\n');
}

function ciReport(runsFile, jobsDir) {
	const seconds = (from, to) => (new Date(to).getTime() - new Date(from).getTime()) / 1000;
	const runs = parseJson(read(runsFile)).filter((run) => run.startedAt && run.updatedAt);
	const done = runs.filter((run) => ['success', 'failure'].includes(run.conclusion));
	if (done.length === 0) {
		return '## CI\n\nNo finished CI runs in the period.\n';
	}
	const time = done.map((run) => seconds(run.startedAt, run.updatedAt));
	const failed = done.filter((run) => run.conclusion === 'failure').length;
	const out = [
		'## CI',
		'',
		`${done.length} finished runs, ${failed} failed (${Math.round((100 * failed) / done.length)} %), ${runs.filter((run) => (run.attempt ?? 1) > 1).length} re-run.`,
		'',
		markdownTable(
			['', 'Median', '9 in 10 within'],
			[['From start to result', duration(median(time)), duration(percentile(time, 0.9))]],
		),
	];
	const jobs = new Map();
	// From the run's creation to its first job's start. A re-run starts long after the run
	// was created, so only first attempts show the wait for a runner.
	const queue = [];
	let files = [];
	try {
		files = jobsDir ? readdirSync(jobsDir).filter((name) => name.endsWith('.json')) : [];
	} catch {
		// No job details were gathered.
	}
	for (const name of files) {
		const [run = {}] = parseJson(read(join(jobsDir, name)));
		const starts = (run.jobs ?? []).map((job) => job.startedAt).filter(Boolean).sort();
		if (run.createdAt && starts.length > 0 && (run.attempt ?? 1) === 1) {
			queue.push(seconds(run.createdAt, starts[0]));
		}
		for (const job of run.jobs ?? []) {
			if (job.conclusion === 'success' && job.startedAt && job.completedAt) {
				const list = jobs.get(job.name) ?? [];
				list.push(seconds(job.startedAt, job.completedAt));
				jobs.set(job.name, list);
			}
		}
	}
	if (jobs.size > 0) {
		const rows = [...jobs]
			.map(([name, list]) => [name, list.length, median(list)])
			.sort((a, b) => b[2] - a[2])
			.map(([name, count, value]) => [name, count, duration(value)]);
		out.push(
			`### Time per job (${files.length} passing runs)`,
			'',
			`The slowest job is how long a run takes. Waiting for a runner: median ${duration(median(queue))}, at most ${duration(Math.max(0, ...queue))}.`,
			'',
			markdownTable(['Job', 'Runs', 'Median'], rows),
		);
	}
	return out.join('\n');
}

const [command, first, second, third] = process.argv.slice(2);
if (command === 'issue' && first) {
	console.log(issueReport(first, second, third));
} else if (command === 'summary' && first) {
	console.log(summaryReport(first, second));
} else if (command === 'ci' && first) {
	console.log(ciReport(first, second));
} else {
	console.error(
		'usage: lifecycle.mjs issue <timeline> [costs.csv] [issue] | summary <dir> [costs.csv] | ci <runs.json> [jobs dir]',
	);
	process.exit(2);
}
